import {prisma} from "@repo/db";
import { commentProducer } from "@repo/kafka";
import { uuid } from "zod";
import {v4} from "uuid"

type reviewDispatchPayload = {
    schemaVersion: 1,
    reviewRunId: number
}

const DISPATCH_WINDOW_MS = 60 * 1000;
const BATCH_SIZE = 25;

function parseReviewDispatchPayload(payload: any): reviewDispatchPayload{
    if(payload.schemaVersion !== 1 || !payload || !("reviewRunId" in payload) || !("schemaVersion" in payload) || typeof payload !== "object"){    
        throw new Error("The payload is invalid") 
    }
    return payload as reviewDispatchPayload
}

function retryDelayMs(attemptCount: number){
    return Math.min(60_000 * 2 * Math.min(attemptCount, 6), 30 * 60_000);
}

async function publishDispatch(workerId: string /*number*/, dispatchId: string /*number*/): Promise<void>{
    const now = new Date()
    const claimed = await prisma.reviewDispatch.updateMany({
        where:{ id: String(dispatchId),
        OR: [
            {
                status: "pending",
                availableAt: {lte: now},
            },
            {
                status: "publishing",
                publishingExpireAt: {lt: now}
            }
        ],
        },
        data:{
            status: "publishing",
            publishingWorkerId: String(workerId),
            publishingExpireAt: new Date(now.getTime() + DISPATCH_WINDOW_MS),
            attemptCount: {increment:  1},
            lastError: null,
        },
    });
    if (claimed.count === 0) return

    try{
        const dispatch = await prisma.reviewDispatch.findUniqueOrThrow({
            where: {id: String(dispatchId)},
        })

        if (dispatch.kind !== "review-comments"){
            throw new Error(`Unsuppoerted dispatch kind ${dispatch.kind}`)
        }

        const payload = parseReviewDispatchPayload(dispatch.payload)
   
        const reviewRun = await prisma.reviewRun.findUnique({
            where: {id: payload.reviewRunId},
            include:{
                pullRequest: {
                    include: {
                        repository: {
                            include: {
                                gitInstallation: true,
                            }
                        }
                    }
                }
            }
        })

        if (!reviewRun){
            throw new Error(`Review run ${payload.reviewRunId} not found`)
        }

        const pullRequest = reviewRun.pullRequest; 
        const repository = pullRequest.repository;
        const gitInstalltion = repository.gitInstallation;
        
        await commentProducer({
            eventId: v4(),
            schemaVersion: 1,
            repositoryId: repository.id,
            pullRequestId: pullRequest.id,
            reviewRunId: reviewRun.id,
            installationId: gitInstalltion.installationId,
            owner: repository.owner,
            repo: repository.name,
            pullNumber: pullRequest.number,
            requestedAt: new Date().toISOString()
        })

        const published = await prisma.reviewDispatch.updateMany({
            where: {
                id: String(dispatchId),
                status: "publishing",
                publishingWorkerId: String(workerId),
            },
            data: {
                status: "published",
                processingExpireAt: null,
                publishedAt: new Date()
            }
        })        
    }
    catch(error){
        const dispatchReview = await prisma.reviewDispatch.findUnique({
            where:{
                id: String(dispatchId),
            },
            select:{
                attemptCount: true
            },
        })

        const attemptCount = dispatchReview?.attemptCount ?? 1;

        await prisma.reviewDispatch.updateMany({
            where: {
                id: String(dispatchId),
                publishingWorkerId: String(workerId),
            },
            data:{
                status: "pending",
                publishingExpireAt: null,
                publishingWorkerId: null,
                availableAt: new Date(Date.now() + retryDelayMs(attemptCount)),
                lastError: error instanceof Error ? error.message.slice(0, 1_000) : "Unknown dispatch publishing error",
            }
        });

        throw error;
    }
}

export async function publishDueReviewDispatches(workerId: string){

    const dueDispatches = await prisma.reviewDispatch.findMany({
    where: {
      OR: [
        {
          status: "pending",
          availableAt: { lte: new Date() },
        },
        {
          status: "publishing",
          publishingExpireAt: { lt: new Date() },
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: BATCH_SIZE,
    select: { id: true },
  });

  for (const dispatch of dueDispatches) {
    try {
      await publishDispatch(workerId, dispatch.id,);
    } catch (error) {
      console.error("Could not publish review dispatch", {
        dispatchId: dispatch.id,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }
}

export async function startReviewDispatchPublisher(workerId: string){
    const run = ()=>{
        void publishDueReviewDispatches(workerId)
    }
    run()
    return setInterval(run, 10_000)

}

// function x(run: ()=>{}){
//     run()
// }

// x(function ())

// type payload = {
//   eventId: string;
//   schemaVersion: 1;
//   repositoryId: number;
//   pullRequestId: number;
//   reviewRunId: number;
//   installationId: string;
//   owner: string;
//   repo: string;
//   pullNumber: number;
//   requestedAt: string;
// }