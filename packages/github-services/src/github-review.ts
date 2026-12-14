import { StringMappingType } from "typescript/unstable/sync";
import {string, z, ZodNumberFormat} from "zod";
import { githubRequest } from ".";
import path from "path";
import { findNextToken } from "typescript/unstable/ast";

const PullRequestFileSchema = z.object({
  sha: z.string(),
  filename: z.string(),
  previous_filename: z.string().optional(),
  status: z.string(),
  additions: z.number().int(),
  deletions: z.number().int(),
  changes: z.number().int(),
  patch: z.string().optional(),
});

const PullRequestHeadSchema = z.object({
    head: z.object({
        sha: z.string(),
    })
})

const GithubReviewCommentSchema = z.object({
    id: z.string(),
    body: z.string()
})

export type GithubReviewComment = z.infer<typeof GithubReviewCommentSchema>

// export type PullRequestFileSchema = {
//     sha: string,
//     filename: string,
//     previous_filename: string,
//     additions: number,
//     deletions: number,
//     changes: number,
//     status: string,
//     patch?: string
// }

export type GithubChangedFile = {
    path: string,
    previous_path: string | null,
    status: string,
    blob_sha: string,
    additions: number,
    deletions: number,
    patch: string |  null
}

export const GithubBlobSchema = z.object({
    sha: z.string(),
    size: z.number().int(),
    encoding: z.literal("base64"),
    content: z.string()
})

export async function fetchPullRequestFiles(owner: string, repo: string, pullNumber: number, token: string
): Promise<GithubChangedFile[]>{
    const files: GithubChangedFile[] = [];
    
    for(let page = 1; page <= 3; page+=1){
        const result = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${pullNumber}/files?per_page=100&page=${page}`,
        token,
        )
        const pageFiles = z.array(PullRequestFileSchema).parse(result)
        files.push(
            ...pageFiles.map((file)=>({
                path: file.filename,
                previous_path: file.previous_filename ?? null,
                status: file.status,
                blob_sha: file.sha,
                additions: file.additions,
                deletions: file.deletions,
                patch: file.patch ?? null
            }))
        )

        if(files.length> 300){
            throw new Error("Pull request with more that 300 files cannot be reviewed")
        }
        if(pageFiles.length < 100){
            break
        }
    }

    return files
}

export async function fetchGithubPrHeadSha(pullNumber: number, token: string, owner: string, repo: string): Promise<string>{
    const result = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${pullNumber}`, token)
    if(!result){
         throw new Error("Fetching pull request head sha unsuccessfull")
    }
    return PullRequestHeadSchema.parse(result).head.sha
}

export async function fetchGithubComment(owner: string, pullNumber: number, token: string, repo: string){
    const reviewComments: GithubReviewComment[] = []
    
    for(let page = 1; page<=4; page+=1){
    const comments = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${pullNumber}/comments?per_page=100&page=${page}`, token)
    
    const pageComments = z.array(GithubReviewCommentSchema).parse(comments)
    reviewComments.push(...pageComments)

    if(pageComments.length < 100){
        break;
    }
}
return reviewComments
}

export async function createReviewComment(input: {
    owner: string, 
    token: string, 
    pullNumber: number, 
    repo: string,
    body: string,
    commitSha: string,
    path: string,
    line: number,
}){
    const result = await githubRequest(`/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/${input.pullNumber}/comments`, input.token, 
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                body: input.body,
                commit_id: input.commitSha,
                path: input.path,
                line: input.line,
                side:"RIGHT"
            })
        }
    )
    return GithubReviewCommentSchema.parse(result)
} 

export async function fetchGitBlob(owner: string, repo: string, token: string, blobsha: string, maximunBytes?: number){
    const maximumBytes = maximunBytes ?? 500_000;

    const result = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${blobsha}`, token)

    const blob = GithubBlobSchema.parse(result)

    if(blob.size > maximumBytes){
        throw new Error("Github blob exceeds maximum bytes")
    }

    return Buffer.from(
        blob.content.replace(/\n/g, ""),
        "base64",
    ).toString("utf-8")

}