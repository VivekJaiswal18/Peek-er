import "dotenv/config"
import express, {Request, Response} from "express";
import cors from "cors"
import bcrypt from "bcrypt"
import {generateAccessToken, generateRefreshToken} from "./utils/tokens"
import cookieParser from "cookie-parser";
import { z } from "zod";
import { prisma } from "@repo/db";
import { authenticate } from "./middlewares/auth.middleware";
import {
  connectGithubInstallation,
  recordGithubInstallation,
  verifyGithubWebhookSignature,
  type GitHubInstallation,
} from "@repo/github-services";
// } from "./services/github.service";
import { commentConsumer, ingestProducer, reviewProducer } from "@repo/kafka";
import { v4 } from "uuid";

const app = express();
const webOrigin = process.env.WEB_APP_URL ?? "http://localhost:3000";
const isProduction = process.env.NODE_ENV === "production";

app.use(cookieParser());
app.use(
  cors({
    origin: webOrigin,
    credentials: true,
  }),
);
app.use(
  express.json(
    {
    verify: (request, _response, buffer) => {
      (request as Request).rawBody = Buffer.from(buffer);
    },
  }
),
);

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
        email: string;
      };
      rawBody?: Buffer;
    }
  }
}

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

const signupSchema = credentialsSchema.extend({
  username: z.string().trim().min(2).max(80),
});

const installationSchema = z.object({
  installationId: z.string().regex(/^\d+$/),
  setupAction: z.string().max(80).nullish(),
});

function authCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax" as const,
    domain: process.env.COOKIE_DOMAIN || undefined,
    path: "/",
    maxAge,
  };
}

async function setAuthCookies(
  response: Response,
  user: { id: number; username: string; email: string },
) {
  const accessToken = await generateAccessToken(user.id, user.email);
  const refreshToken = await generateRefreshToken(user.username, user.email);

  response.cookie(
    "accessToken",
    accessToken,
    authCookieOptions(6 * 60 * 60 * 1000),
  );
  response.cookie(
    "refreshToken",
    refreshToken,
    authCookieOptions(10 * 24 * 60 * 60 * 1000),
  );

  await prisma.user.update({
    where: { id: user.id },
    data: { refreshToken },
  });

  return accessToken;
}

app.get("/health", (_request, response) => {
  response.status(200).json({ status: "ok" });
});

app.post("/signup", async (request: Request, response: Response) => {
  const parsed = signupSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({
      message:
        "Enter a valid name, email, and password of at least 8 characters",
    });
  }

  try {
    const { username, email, password } = parsed.data;
    const existingUser = await prisma.user.findUnique({ where: { email } });

    if (existingUser) {
      return response.status(409).json({ message: "User already exists" });
    }

    const user = await prisma.user.create({
      data: {
        username,
        email,
        password: await bcrypt.hash(password, 10),
      },
    });
    const accessToken = await setAuthCookies(response, user);

    return response.status(201).json({
      message: "User created successfully",
      accessToken,
      user: { id: user.id, username: user.username, email: user.email },
    });
  } catch (error) {
    console.error("Signup error", error);
    return response.status(500).json({ message: "Signup failed" });
  }
});

app.post("/login", async (request: Request, response: Response) => {
  const parsed = credentialsSchema.safeParse(request.body);
  if (!parsed.success) {
    return response
      .status(400)
      .json({ message: "Enter a valid email and password" });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });
    if (!user || !(await bcrypt.compare(parsed.data.password, user.password))) {
      return response
        .status(401)
        .json({ message: "Invalid email or password" });
    }

    await setAuthCookies(response, user);
    return response.status(200).json({
      message: "Logged in successfully",
      user: { id: user.id, username: user.username, email: user.email },
    });
  } catch (error) {
    console.error("Login error", error);
    return response.status(500).json({ message: "Login failed" });
  }
});

app.post("/logout", (_request: Request, response: Response) => {
  const options = authCookieOptions(0);
  response.clearCookie("accessToken", options);
  response.clearCookie("refreshToken", options);
  return response.status(200).json({ message: "Logged out" });
});

// app.get("/me", authenticate, async (request: Request, response: Response) => {
//   const user = await prisma.user.findUnique({
//     where: { id: request.user!.id },
//     select: { id: true, username: true, email: true },
//   });
//   if (!user) return response.status(404).json({ message: "User not found" });
//   return response.status(200).json({ user });
// });

app.post(
  "/github/installations",
  authenticate,
  async (request: Request, response: Response) => {
    const parsed = installationSchema.safeParse(request.body);
    if (!parsed.success) {
      return response
        .status(400)
        .json({ message: "Invalid GitHub installation ID" });
    }

    try {
      const result = await connectGithubInstallation(
        request.user!.id,
        parsed.data.installationId,
      );

    // await ingestProducer()

      return response.status(200).json({
        message: "GitHub installation connected successfully",
        setupAction: parsed.data.setupAction ?? null,
        installation: {
          id: result.installation.id,
          installationId: result.installation.installationId,
          accountLogin: result.installation.accountLogin,
          accountType: result.installation.accountType,
        },
        repositoryCount: result.repositories.length,
      });
    } catch (error) {
      console.error("Connect GitHub installation error", error);
      return response.status(502).json({
        message:
          error instanceof Error
            ? error.message
            : "Could not connect GitHub installation",
      });
    }
  },
);

app.get(
  "/github/installations",
  authenticate,
  async (request: Request, response: Response) => {
    const installations = await prisma.gitInstallation.findMany({
      where: { userId: request.user!.id },
      select: {
        id: true,
        installationId: true,
        accountLogin: true,
        accountType: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { repository: true } },
      },
    });
    return response.status(200).json({ installations });
  },
);

app.get(
  "/github/repositories",
  authenticate,
  async (request: Request, response: Response) => {
    const repositories = await prisma.repository.findMany({
      where: { userId: request.user!.id, provider: "github" },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        owner: true,
        name: true,
        repoUrl: true,
        defaultBranch: true,
        createdAt: true,
        updatedAt: true,
        gitInstallation: {
          select: { accountLogin: true, accountType: true },
        },
        _count: { select: { pullRequests: true } },
      },
    });
    return response.status(200).json({ repositories });
  },
);

app.post("/github/webhook", async (request: Request, response: Response) => {
  const signatureHeader = request.headers["x-hub-signature-256"];
  const signature = Array.isArray(signatureHeader)
    ? signatureHeader[0]
    : signatureHeader;

  if (
    !request.rawBody ||
    !verifyGithubWebhookSignature(request.rawBody, signature)
  ) {
    return response
      .status(401)
      .json({ message: "Invalid GitHub webhook signature" });
  }

  const eventHeader = request.headers["x-github-event"];
  const event = Array.isArray(eventHeader) ? eventHeader[0] : eventHeader;
  const body = request.body as {
    action?: string;
    installation?: GitHubInstallation;
    pull_request?: {
      id: number,
      number: number,
      title: string,
      user: {
        login: string,
      },
      base: {
        ref: string,
        sha: string,
      },
      head: {
        ref: string,
        sha: string,
      },
    },
    repository?:{
      id: number,
      name: string,
      full_name: string,
      clone_url: string,
      default_branch: string,
      owner: {
        login: string
      },
    }
  };

  try {
    if (event === "ping") {
      return response.status(200).json({ message: "pong" });
    }

    if (event === "installation" && body.installation) {
      if (body.action === "deleted") {
        await prisma.gitInstallation.updateMany({
          where: { installationId: String(body.installation.id) },
          data: { userId: null },
        });
        return response
          .status(200)
          .json({ message: "Installation disconnected" });
      }

      await recordGithubInstallation(body.installation);
      return response.status(202).json({ message: "Installation recorded" });
    }

    if (event === "installation_repositories" && body.installation) {
      const installation = await prisma.gitInstallation.findUnique({
        where: { installationId: String(body.installation.id) },
      });
      if (installation?.userId != null) {
        await connectGithubInstallation(
          installation.userId,
          installation.installationId,
        );
      } //add updation of removed repo access with status inactive in schema for that repo
      return response
        .status(200)
        .json({ message: "Repository access synchronized" });
    }

    if(event === "pull_request" && body.repository && body.pull_request && body.installation && ["opened", "reopened", "synchronize"].includes(body.action ?? "")){
      const pullRequestPayload = body.pull_request;
      const installationPayload = body.installation;
      const repositoryPayload = body.repository;
       const repo = await prisma.repository.findUnique({
        where: {
          provider_providerRepoId: {
          providerRepoId: String(body.repository.id),
          provider: "github"
          }
        },
        include: {
          gitInstallation: true
        },
       })

       if (!repo){
        throw new Error("Github repository not connected yet")
       }
       if(body.installation.id !== Number(repo.gitInstallation.installationId)){
        throw new Error("Git Installation does not have access to this repository!")
       }

       const result = await prisma.$transaction(async (tx)=>{
         const pullRequest = await tx.pullRequest.upsert({
           where:{
             repositoryId_number:{
               repositoryId: repo.id,
               number: pullRequestPayload.number
              }
            },
            create:{
              repositoryId: repo.id,
              providerPrId: String(pullRequestPayload.id),
              number: pullRequestPayload.number,
              title: pullRequestPayload.title,
              author: pullRequestPayload.user.login,
              state: "open",
              baseBranch: pullRequestPayload.base.ref,
              headBranch: pullRequestPayload.head.ref,
              baseSha: pullRequestPayload.base.sha,
              headSha: pullRequestPayload.head.sha,
              // diffUrl: 
            },
            update:{
              title: pullRequestPayload.title,
              baseBranch: pullRequestPayload.base.ref,
              headBranch: pullRequestPayload.head.ref,
              baseSha: pullRequestPayload.base.sha,
              headSha: pullRequestPayload.head.sha,
              state: "open"
            }
          }
       )
       const reviewRun = await prisma.reviewRun.create({
         data: {
           userId: repo.userId,
           pullRequestId: pullRequestPayload.id,
           status: "queued",
           triggerType: "webhook",
           model: "OpenAI-120b OSS",
           startedAt: new Date().toISOString(),
          }
        })
        return{
          reviewRun,
          pullRequest
        }
      })
        await reviewProducer({
        eventId: v4(),
        schemaVersion: 1,
        repositoryId: Number(repo.providerRepoId),
        pullRequestId: body.pull_request.id,
        reviewRunId: result.reviewRun.id,
        installationId: String(repo.gitInstallationId),
        owner: repo.owner,
        repo: repo.name,
        pullNumber: body.pull_request.number,
        baseSha: body.pull_request.base.sha,
        headSha: body.pull_request.head.sha,
        requestedAt: new Date().toISOString()
      })

      // await commentConsumer({})
    }

    return response.status(200).json({ message: "Event ignored" });
  } catch (error) {
    console.error("GitHub webhook error", error);
    return response
      .status(500)
      .json({ message: "GitHub webhook processing failed" });
  }
});

app.post(
  "/review-run",
  authenticate,
  (_request: Request, response: Response) => {
    // AgentProducer(diffs)
    return response
      .status(501)
      .json({ message: "Review job publishing is not implemented" });
  },
);

app.listen(8080)
// const port = Number(process.env.PORT ?? 8080);
// app.listen(port, () => {
//   console.log(`Peek-er API listening on port ${port}`);
// });



// handle the reviewConsumer, commentConsumer*, inside reviewConsumer start the ai workflow for review, handle quickFix separetly with sandbox, create ondemand tree-sitter, ripgrep ast, or scip, ts-morph, put bare git in efs and increment it on every pr and use this as base in the sandbox + the diff on top of it to skip cloning entire repo and patch fix on it, only after that plan about storing repo index in pg db

// test quick-fix flow and complete quick-fix flow

//for quickfix maybe do shallow copy from git bare and then run it first to get the issue in current code and then start fixing or adding code in it