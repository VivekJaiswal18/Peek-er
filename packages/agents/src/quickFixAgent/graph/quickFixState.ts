import { MessagesValue, StateSchema, ReducedValue } from "@langchain/langgraph";
import {z} from "zod"

export const FixAgentState: any = new StateSchema({
    messages: MessagesValue,
    // deployment_id: z.number().int(),
    // buildLog: z.string(),
    diff: z.string(),
    issueFile: z.string(),
    fixingPlan: z.string(),
    summary: z.string(),
    verifiedDiff: z.string().default(""),
    attempts: new ReducedValue(z.number().default(0), {reducer: (x, y)=> x + y}),
    llmCalls: new ReducedValue(
        z.number().default(0),
        {reducer: (x, y)=> x + y}
    ),
})


export type FixGraphState = typeof FixAgentState