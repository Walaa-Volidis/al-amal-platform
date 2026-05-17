import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { data_config } from '../config/config.js';

const s3 = new S3Client({
  region: data_config.region,
  endpoint: data_config.endpoint || undefined,
  forcePathStyle: !!data_config.endpoint,
  credentials: {
    accessKeyId: data_config.accessKeyId,
    secretAccessKey: data_config.secretAccessKey,
  },
});

export async function generatePresignedUrl(filename, fileType) {
  const key = `patients/${filename}`;
  const command = new PutObjectCommand({
    Bucket: data_config.bucketName,
    Key: key,
    ContentType: fileType,
  });
  const url = await getSignedUrl(s3, command, { expiresIn: 300 });
  return { url, key };
}


export async function deleteReportFile(key) {
  const command = new DeleteObjectCommand({
    Bucket: data_config.bucketName,
    Key: key,
  });
  await s3.send(command);
}