import {reviewConsumer, commentProducer, PrReviewRequestPayload, commentConsumer, PrCommentRequestPayload} from "@repo/kafka"
import {z} from "zod"
import { prisma } from "@repo/db"
import {} from "@repo/github-services";
import {v4} from "uuid";
import { handleReviewEvent } from "./review-handler";
import { handleCommentEvent } from "./comment-handler";

export async function reviewWorker(){
  const workerId = v4();
  await reviewConsumer(async (payload: PrReviewRequestPayload, consumerContext)=>{
    await handleReviewEvent(payload, {workerId, heartbeat: consumerContext.heartbeat})
  })
}

 export async function commentWorker(){
    const workerId = v4()
    await commentConsumer(async(payload: PrCommentRequestPayload)=>{
        await handleCommentEvent(workerId, payload)
       })
    }
  
    // const reviewRun = await prisma.reviewRun.findFirst({
    //   where: {
    //     pullRequestId: payload.pullRequestId,
    //     // status: "queued" || "failed",
    //   }
    // }) 
    // if(reviewRun){
    //   if(reviewRun.status=="completed" || reviewRun.status == "running"){
    //     return ("Review run is still running or completed")
    //   }

// const readToken =
//   await tokenProvider.getReadToken({
//     installationId:
//       repository.gitInstallation.installationId,
//     providerRepoId:
//       Number(repository.providerRepoId),
//   });

// const prBundle =
//   await github.fetchPullRequestBundle({
//     owner: repository.owner,
//     repo: repository.name,
//     pullNumber: pullRequest.number,
//     expectedHeadSha: run.headSha,
//     token: readToken.token,
//     limits: {
//       maxFiles: 200,
//       maxDiffBytes: 2_000_000,
//       maxFileBytes: 500_000,
//     },
//   });
      //orchestration
      //guardrails
      //idempotency
      //gateway
      //evals
      //etc

