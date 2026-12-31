import { ReviewGraphState } from "../state"
import {scanGitleaks, scanSemgrep, scanHadolint, scanShellcheck, scanActionlint, scanOsv, normalizeScannerResults} from "../utils"
import {tool} from "@langchain/core/tools"

export async function scannerNode(state: ReviewGraphState){
  const result = ( await Promise.all([
    scanGitleaks(state.changedFiles, state.workspaceRoot),
    scanSemgrep(state.changedFiles, state.workspaceRoot),
    scanHadolint(state.changedFiles, state.workspaceRoot),
    scanShellcheck(state.changedFiles, state.workspaceRoot),
    scanActionlint(state.changedFiles, state.workspaceRoot),
    scanOsv(state.changedFiles, state.workspaceRoot),
  ])
).flatMap((batch)=> batch)
  
  const normalizedResult = normalizeScannerResults(result)

  return{
    scannerFindings: normalizedResult.findings, 
    scannerErrors: normalizedResult.errors 
  }
} 

