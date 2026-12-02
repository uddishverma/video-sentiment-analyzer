import { randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { base, requireActor } from "./api-base";
import {
  list,
  insert,
  save,
  get,
  remove,
  unpack,
  reserve,
  release,
} from "./db";
import { demoAnalysis, resultSchema } from "./analysis";
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import {
  SageMakerRuntimeClient,
  InvokeEndpointCommand,
} from "@aws-sdk/client-sagemaker-runtime";
export const app = base();
app.use("/analyses/*", requireActor);
app.use("/analyses", requireActor);
app.get("/analyses", async (c) => {
  const rows = unpack<any>(await list(c.get("actor").tenant, "analysis"));
  return c.json({
    items: rows,
    mode: process.env.INFERENCE_MODE || "demo",
    limit: 50,
  });
});
app.post("/analyses", async (c) => {
  const actor = c.get("actor");
  if (Number(c.req.header("content-length") || 0) > 22 * 1024 * 1024)
    return c.json({ error: "Maximum video size is 20 MB" }, 413);
  const form = await c.req.formData();
  const title = String(form.get("title") || "Untitled analysis")
      .trim()
      .slice(0, 120),
    transcript = String(form.get("transcript") || "");
  const video = form.get("video");
  if (transcript.length > 20000)
    return c.json({ error: "Transcript exceeds 20,000 characters" }, 400);
  const file = video instanceof File && video.size > 0 ? video : null;
  if (
    file &&
    (file.size > 20 * 1024 * 1024 ||
      !["video/mp4", "video/webm", "video/quicktime"].includes(file.type))
  )
    return c.json({ error: "Upload MP4, WebM or MOV, up to 20 MB" }, 400);
  const mode = process.env.INFERENCE_MODE || "demo";
  if (!["demo", "transformers", "sagemaker"].includes(mode))
    return c.json({ error: "Unsupported inference mode" }, 503);
  if (mode === "demo" && !transcript.trim())
    return c.json(
      {
        error:
          "Demo mode needs a transcript. It does not infer audio or visuals.",
      },
      400,
    );
  if (mode !== "demo" && !file)
    return c.json({ error: "A video is required for model inference" }, 400);
  const month = new Date().toISOString().slice(0, 7);
  const reservation = `usage:${actor.tenant}:${month}`;
  if (!(await reserve(reservation, actor.tenant, 50)))
    return c.json({ error: "Monthly limit of 50 analyses reached" }, 429);
  const id = randomUUID();
  let localPath: string | undefined, s3Key: string | undefined;
  const item: any = {
    id,
    title,
    createdAt: new Date().toISOString(),
    status: "processing",
    bytes: file?.size || 0,
    result: null,
    elapsedMs: 0,
  };
  await save({
    id,
    tenant: actor.tenant,
    kind: "analysis",
    payload: JSON.stringify(item),
  });
  const started = performance.now();
  try {
    let result;
    if (mode === "demo") result = demoAnalysis(transcript);
    else {
      const bytes = Buffer.from(await file!.arrayBuffer());
      if (mode === "sagemaker") {
        if (!process.env.S3_BUCKET || !process.env.SAGEMAKER_ENDPOINT)
          throw new Error("S3_BUCKET and SAGEMAKER_ENDPOINT required");
        s3Key = `videos/${actor.tenant.replace(/[^a-zA-Z0-9_-]/g, "_")}/${id}`;
        await new S3Client({}).send(
          new PutObjectCommand({
            Bucket: process.env.S3_BUCKET,
            Key: s3Key,
            Body: bytes,
            ContentType: file!.type,
            ServerSideEncryption: "AES256",
          }),
        );
        const response = await new SageMakerRuntimeClient({}).send(
          new InvokeEndpointCommand({
            EndpointName: process.env.SAGEMAKER_ENDPOINT,
            ContentType: "application/json",
            Body: Buffer.from(
              JSON.stringify({
                bucket: process.env.S3_BUCKET,
                key: s3Key,
                transcript,
              }),
            ),
          }),
        );
        result = resultSchema.parse(
          JSON.parse(new TextDecoder().decode(response.Body)),
        );
        result.source = "sagemaker";
      } else {
        await mkdir("data/uploads", { recursive: true });
        localPath = `data/uploads/${id}`;
        await writeFile(localPath, bytes);
        if (!process.env.INFERENCE_URL || !process.env.INFERENCE_TOKEN)
          throw new Error("Configure authenticated inference service");
        const body = new FormData();
        body.set("video", file!);
        body.set("transcript", transcript);
        const response = await fetch(
          new URL("/analyze", process.env.INFERENCE_URL),
          {
            method: "POST",
            headers: { Authorization: `Bearer ${process.env.INFERENCE_TOKEN}` },
            body,
            signal: AbortSignal.timeout(180000),
          },
        );
        if (!response.ok)
          throw new Error("Inference worker rejected the request");
        result = resultSchema.parse(await response.json());
      }
    }
    item.result = result;
    item.status = "complete";
    item.elapsedMs = Math.round(performance.now() - started);
  } catch (e) {
    console.error(
      "Analysis failure",
      e instanceof Error ? e.message : "unknown",
    );
    item.status = "failed";
    item.error =
      "Analysis failed. Check model service and cloud configuration, then retry.";
    await release(reservation);
  } finally {
    if (localPath) await unlink(localPath).catch(() => {});
    if (s3Key)
      await new S3Client({})
        .send(
          new DeleteObjectCommand({
            Bucket: process.env.S3_BUCKET,
            Key: s3Key,
          }),
        )
        .catch(() =>
          console.error("S3 cleanup failed; lifecycle expiration required"),
        );
  }
  await save({
    id,
    tenant: actor.tenant,
    kind: "analysis",
    payload: JSON.stringify(item),
  });
  return c.json(item, item.status === "complete" ? 201 : 502);
});
app.delete("/analyses/:id", async (c) => {
  const row = await get(c.req.param("id"));
  if (!row || row.tenant !== c.get("actor").tenant || row.kind !== "analysis")
    return c.json({ error: "Not found" }, 404);
  if (c.get("actor").role !== "admin")
    return c.json({ error: "Admin role required" }, 403);
  if (JSON.parse(row.payload).status === "processing")
    return c.json({ error: "Analysis is still processing" }, 409);
  await remove(row.id);
  return c.json({ ok: true });
});
