import { StateGraph } from "@langchain/langgraph";
import { FixState } from "./quickFixState";

export const fixGraph: any = new StateGraph(FixState)
    .addNode("getContext", getContext)
    .addNode("getContext", getContext)
    .addConditionalEdges()
    .addEdge()
    .addEdge()
    .addEdge()
    .addEdge()