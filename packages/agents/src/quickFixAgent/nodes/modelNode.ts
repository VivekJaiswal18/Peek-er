import { GraphNode } from "@langchain/langgraph"
import { FixState } from "../graph/quickFixState"
import {SystemMessage} from "@langchain/core/messages"
import { stat } from "fs"

export const modelNode: GraphNode<typeof FixState> = async (state)=>{
    const response = await modelWithTools.invoke({
        new SystemMessage(SYSTEM_MESSAGE),
        ...state.messages
    })
    return{
        messages: [response],
        llmCalls: 1
    }
}