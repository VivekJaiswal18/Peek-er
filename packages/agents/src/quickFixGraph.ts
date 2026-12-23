import { StateGraph } from "@langchain/langgraph";

export const fixGraph: any = new StateGraph(FixState)
    .addNode("getContext", getContext)
    .addNode("getContext", getContext)