import { PrCommentRequestPayload } from "@repo/kafka";
import {prisma} from "@repo/db"
import { RepositoryCredentials$ } from "@aws-sdk/client-ecs";
import { createInstallationAccessToken, fetchPullRequestFiles, githubRequest, fetchGithubPrHeadSha, createReviewComment, fetchGithubComment, GithubReviewComment } from "@repo/github-services";

const COMMENT_WINDOW_MS = 5*6*1000; 
const MAX_ATTEMPT_COUNT = 3;
export async function handleCommentEvent(workerId: string, payload: PrCommentRequestPayload){

    const reviewRun = await prisma.reviewRun.findUnique({
        where: {id: payload.reviewRunId},
        include: {
            pullRequest: {
                include: {
                repository: {
                    include: {
                    gitInstallation: true
                }
            }
        }
    }}
    })

    if (!reviewRun || reviewRun.status !== "completed") return

    const pullRequest = reviewRun?.pullRequest
    const repository = pullRequest?.repository
    const gitInstallation = repository?.gitInstallation

    if(reviewRun.pullRequestId !== payload.pullRequestId ||
        gitInstallation.installationId !== payload.installationId ||
        repository.id !== payload.repositoryId
    ){
        throw new Error ('Comment event does not match review run')
    }

    if(!reviewRun.reviewedHeadSha){
        throw new Error("The review run event does not have any reviewed headSha")
    }

    const token = await createInstallationAccessToken(gitInstallation.installationId)

    const pullRequestFiles = await fetchPullRequestFiles(repository.owner, repository.name, pullRequest.number, String(token))

    const PullRequestHeadSha = await fetchGithubPrHeadSha(pullRequest.number, token.token, repository.owner, repository.name)
    
    if(PullRequestHeadSha !== reviewRun.reviewedHeadSha){
        const result = await prisma.reviewComment.updateMany({
            where:{reviewRunId: reviewRun.id},
            data:{
                status: "dismissed",
                processingExpireAt: null,
                processingWorkerId: null,
                lastError: "Pull request changed after the review was created"
            }
        })
        return
    }

    const listReviewComments = await fetchGithubComment(repository.owner, pullRequest.number, token.token, repository.name)

    const comments = await prisma.reviewComment.findMany({
        where: {
            reviewRunId: reviewRun.id,
            OR:[
                {
                    status: "pending"
                },
                {
                    status:"posting",
                    processingExpireAt: 
                    {lt: new Date()},
                },
            ],
        },
        orderBy:{id: "asc"},
        take: 20,
    })

for (const comment of comments){
    const claimed = await prisma.reviewComment.updateMany({
        where: {
            id: comment.id,
            OR:[
                {
                    status: "pending",
                },
                {
                    status: "posting",

                }
            ]
        },
        data:{
            status: "posting",
            processingExprieAt: new Date(Date.now()+ COMMENT_WINDOW_MS),
            processingWorkerId: workerId,
            attemptCount: {increment: 1},
            lastAttempt: new Date(),
            lastError: null,
        }
    })

    if(claimed.count === 0) continue

    try{
        const marker = `<!-- peeker-review:${comment.fingerprint} -->`
        const existingComments = listReviewComments.find((comment: GithubReviewComment) =>{
            comment.body.includes(marker)
        })

        if(existingComments){
            const result = await prisma.reviewComment.updateMany({
                where: {
                    id: comment.id,
                    processingWorkerId: workerId,
                },
                data:{
                    status: "posted",
                    processingExpireAt: null,
                    processingWorkerId: null,
                    postedAt: new Date(),
                    providerCommentId: existingComments.id
                }
            });
            continue;
        }

        if(!comment.filePath || !comment.lineNumber){
            throw new Error("The comment does not have any path or line number")
        }

        const input = {
            owner: repository.owner,
            token: token.token,
            pullNumber: pullRequest.number,
            repo: repository.name,
            body: comment.body,
            commitSha: pullRequest.headSha,
            path: comment.filePath,
            line: comment.lineNumber
        }
        const createdComment = await createReviewComment(input)

        const reviewComment = await prisma.reviewComment.updateMany({
                where: {
                    id: comment.id,
                    processingWorkerId: workerId,
                },
                data:{
                    status: "posted",
                    processingExpireAt: null,
                    processingWorkerId: null,
                    postedAt: new Date(),
                    providerCommentId: String(createdComment.id),
                    lastError: null,
                }
            });

    }
    catch(error){
        const latest = await prisma.reviewComment.findUnique({
            where:{id: comment.id},
            select:{
                attemptCount: true,
            }
        })

        const failed = (latest?.attemptCount ?? MAX_ATTEMPT_COUNT) >= MAX_ATTEMPT_COUNT;

        const result = await prisma.reviewComment.updateMany({
            where: {
                id: comment.id,
                processingWorkerId: workerId
            },
            data:{
                status: "failed",
                processingExpireAt: new Date(),
                processingWorkerId: null,
                postedAt: null,
                providerCommentId: null,
                lastError: error instanceof Error ? error.message.slice(0, 1_000) :"Unable to post the comment on github",
                lastAttempt: new Date(),
                attemptCount: {increment: 1}
            }
        })
        if (!failed) throw error;
    }

}
}