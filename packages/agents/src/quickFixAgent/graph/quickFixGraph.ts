import { START, StateGraph, END } from "@langchain/langgraph";
import { FixGraphState, FixAgentState } from "./quickFixState";
import { modelNode } from "../nodes/modelNode";
import { toolNode } from "../nodes/toolNode";
import {shouldContinue, afterTools} from "../nodes/conditionalEdge"

export const fixAgentGraph: FixGraphState = new StateGraph(FixAgentState)
    .addNode("modelNode", modelNode)
    .addNode("toolNode", toolNode)

    .addEdge(START, modelNode)
    .addConditionalEdges(modelNode, afterTools, ["toolNode", END])
    .addConditionalEdges("toolNode", afterTools, ["modelNode", END])
    .compile()

    //quick-fix types-
    //1. When automated checks fail and need some small fix
    //2. feature request
    //3. issue fixing
    //4. 