import { PrReviewRequestPayload } from "@repo/kafka"
import {prisma} from "@repo/db"
import {requiredEnvironment, githubPrivateKey, createGithubAppJwt, githubRequest, getGithubInstallation, createInstallationAccessToken, fetchPullRequestFiles, buildCodeContext} from "@repo/github-services"
import {runCodeReview} from "./run-code-review"

type reviewContext = {
    workerId: string,
    heartbeat: () => Promise<void>
}

const MAX_ATTEMPTS = 3;
const PROCESSING_TIME_MS = 5*60*1000; 
export async function handleReviewEvent(payload: PrReviewRequestPayload, context: reviewContext){
    // do all db checks
    const reviewRun = await prisma.reviewRun.findUnique({
        where:{
            id: payload.reviewRunId,
        },
        include:{
            pullRequest: {
                include: {
                    repository: {
                        include: {
                            gitInstallation: true
                        }
                    }
                }
            }
        }
    }) 

    if(!reviewRun){
        throw new Error(`Review run ${payload.reviewRunId} does not exist`)
    }

    const pullRequest = reviewRun.pullRequest
    const repository = pullRequest.repository
    const gitInstallation = repository.gitInstallation

    if(payload.installationId !== gitInstallation.installationId){
        throw new Error("The installation Id does not match")
    }
    
    if(payload.pullRequestId !== reviewRun.pullRequestId ||
        payload.repositoryId !== Number(repository.providerRepoId)
    ){
        throw new Error("The review event does not match the PR Id")
    }

    if(payload.owner !== repository.owner ||
        payload.repo !== repository.name
    ){
        throw new Error("The review event does not match the repository datails")
    }

    if(payload.headSha !== pullRequest.headSha){ // to be first
        await prisma.reviewRun.update({
            where:{
                id: payload.reviewRunId
            },
            data:{
                status: "superseded",
                finishedAt: new Date()
            }
        })
        return 
        // throw new Error("The review run event is using stale commit")
    }

    const now = new Date();

    const started = await prisma.reviewRun.updateMany({
        where: {
            id: reviewRun.id,
            OR:[
                {
                    status: "queued",
                },
                {
                    status: "running",
                    processingExpireAt: {
                        lt: now,
                    },
                }
            ],
        },
        data:{
            status: "running",
            processingWorkerId: context.workerId,
            processingExpireAt: new Date(now.getTime() + PROCESSING_TIME_MS),
            attemptCount: {
                increment: 1
            },
            reviewedHeadSha: pullRequest.headSha,
            lastAttempt: now,
            errorMessage: null
        },
    })



    if (started.count === 0) {
    const current = await prisma.reviewRun.findUnique({
        where: {
          id: reviewRun.id,
        },
        select: {
          status: true,
          processingExpireAt: true,
        },
      });

    if (
      current?.status === "completed" ||
      current?.status === "running" ||
      current?.status === "superseded"
    ) {
      return;
    }

    throw new Error(
      `Review run cannot start from status ${current?.status}`,
    );
  }

  await context.heartbeat();
//   await renewProcessExpiry()

  try {
    /*
     * This is the only function this Kafka handler
     * calls to perform the actual code review.
     *
     * LangGraph will be added inside runCodeReview()
     * in the next section.
     */

    const token = await createInstallationAccessToken(gitInstallation.installationId) // gives accesstoken for all the repos
    const changedFiles = await fetchPullRequestFiles(repository.owner, repository.name, pullRequest.number, token.token /*String(token)*/)
    const PreparedCodeContext = await buildCodeContext({owner: repository.owner, repo: repository.name, token: token.token, changedFiles: changedFiles})

    await runCodeReview({
      reviewRunId: reviewRun.id,
      workerId: context.workerId,
      repositoryName: `${repository.owner}/${repository.name}`,
      pullNumber: pullRequest.number,
      headSha: pullRequest.headSha,
      workspaceRoot: string,
      // heartbeat: context.heartbeat,
      preparedCodeContext: PreparedCodeContext
    });
  } 
  catch (error) {
    const latest = await prisma.reviewRun.findUnique({
        where: {
          id: reviewRun.id,
        },
        select: {
          attemptCount: true,
        },
      });

    const shouldRetry =
      (latest?.attemptCount ?? MAX_ATTEMPTS) <
      MAX_ATTEMPTS;

    await prisma.reviewRun.updateMany({
      where: {
        id: reviewRun.id,
        processingWorkerId: context.workerId,
      },
      data: {
        status: shouldRetry
          ? "queued"
          : "failed",
        processingWorkerId: null,
        processingExpireAt: null,
        errorMessage:
          error instanceof Error
            ? error.message.slice(0, 1_000)
            : "Unknown review processing error",
      },
    });

    if (shouldRetry) {
      // Kafka can deliver the message again.
      throw error;
    }

    console.error(
      `Review run ${reviewRun.id} failed after ${MAX_ATTEMPTS} attempts`,
      error,
    );
  }

}