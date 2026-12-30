import { ChatOpenAI } from "@langchain/openai";
import {StructuredToolInterface} from "@langchain/core/tools"
import { searchLog } from "./searchLog";
import { applyFix } from "./applyFixTool";
import { readFile } from "./readFileTool";
import { searchDiff } from "./searchDIff";
import { testPatch } from "./testPatchTool";

const model = new ChatOpenAI({
    model: "nemotron",
    temperature: 0,
    maxRetries: 3,
    timeout: 120_000,
    configuration: {baseURL: process.env.LLM_BASE_URL}
})

export const tools: StructuredToolInterface[] = [searchLog, searchDiff, readFile, applyFix, testPatch];
export const toolsByName: any = Object.fromEntries(tools.map((t)=>[t.name, t]))
export const modelWithTools: any = model.bindTools(tools)