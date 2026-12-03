import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export type StoredObject = {
  key: string;
  etag?: string;
};

export interface ObjectStore {
  putText(input: { key: string; body: string; contentType: string; metadata?: Record<string, string> }): Promise<StoredObject>;
}

export class R2ObjectStore implements ObjectStore {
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

  async putText(input: { key: string; body: string; contentType: string; metadata?: Record<string, string> }): Promise<StoredObject> {
    const result = await this.client.send(new PutObjectCommand({
      Bucket: this.input.bucket,
      Key: input.key,
      Body: input.body,
      ContentType: input.contentType,
      ...(input.metadata ? { Metadata: input.metadata } : {})
    }));
    return { key: input.key, ...(result.ETag ? { etag: result.ETag } : {}) };
  }

  async getText(key: string): Promise<string | undefined> {
    try {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.input.bucket, Key: key }));
      return await result.Body?.transformToString();
    } catch (error) {
      if (typeof error === "object" && error && (error as { name?: string }).name === "NoSuchKey") return undefined;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.input.bucket, Key: key }));
  }
}

export function r2StoreFromEnv(env: NodeJS.ProcessEnv = process.env): R2ObjectStore {
  const missing = ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"].filter((key) => !env[key] || env[key]?.includes("replace-"));
  if (missing.length > 0) throw new Error(`Missing required R2 configuration: ${missing.join(", ")}`);
  return new R2ObjectStore({
    accountId: env.R2_ACCOUNT_ID!,
    bucket: env.R2_BUCKET!,
    accessKeyId: env.R2_ACCESS_KEY_ID!,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!
  });
}
