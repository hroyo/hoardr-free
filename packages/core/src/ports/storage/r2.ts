import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { StorageObjectInput, StoragePort } from "../interfaces.js";

export class R2StoragePort implements StoragePort {
  private readonly client: S3Client;

  constructor(private readonly input: { accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string }) {
    this.client = new S3Client({
      region: "auto",
      endpoint: `https://${input.accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      credentials: {
        accessKeyId: input.accessKeyId,
        secretAccessKey: input.secretAccessKey
      }
    });
  }

  async putObject(input: StorageObjectInput): Promise<{ key: string; etag: string }> {
    const result = await this.client.send(new PutObjectCommand({
      Bucket: this.input.bucket,
      Key: input.key,
      Body: input.body,
      ContentType: input.contentType,
      ...(input.metadata ? { Metadata: input.metadata } : {})
    }));
    return { key: input.key, etag: result.ETag ?? "" };
  }

  async getObject(key: string): Promise<Uint8Array | undefined> {
    try {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.input.bucket, Key: key }));
      if (!result.Body) return undefined;
      return await result.Body.transformToByteArray();
    } catch (error) {
      if (typeof error === "object" && error && (error as { name?: string }).name === "NoSuchKey") return undefined;
      throw error;
    }
  }

  async createSignedReadUrl(key: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.input.bucket, Key: key }), { expiresIn: expiresInSeconds });
  }

  async createSignedUploadUrl(key: string, contentType: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(this.client, new PutObjectCommand({ Bucket: this.input.bucket, Key: key, ContentType: contentType }), { expiresIn: expiresInSeconds });
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.input.bucket, Key: key }));
  }
}

export function r2StorageFromEnv(env: NodeJS.ProcessEnv = process.env): R2StoragePort {
  const missing = ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"].filter((key) => !env[key] || env[key]?.includes("replace-"));
  if (missing.length > 0) throw new Error(`Missing required R2 configuration: ${missing.join(", ")}`);
  return new R2StoragePort({
    accountId: env.R2_ACCOUNT_ID!,
    bucket: env.R2_BUCKET!,
    accessKeyId: env.R2_ACCESS_KEY_ID!,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!
  });
}
