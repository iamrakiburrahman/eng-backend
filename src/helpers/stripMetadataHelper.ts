import fs from "fs/promises";
import os from "os";
import path from "path";
import crypto from "crypto";
import ffmpeg from "fluent-ffmpeg";
import ffmpegStatic from "ffmpeg-static";

if (ffmpegStatic) {
  ffmpeg.setFfmpegPath(ffmpegStatic);
}

/**
 * Strips EXIF/GPS and container metadata from uploaded images and videos
 * using ffmpeg (-map_metadata -1) before uploading to S3.
 */
export const stripFileMetadata = async (
  file: Express.Multer.File
): Promise<Express.Multer.File> => {
  if (!file?.buffer || !ffmpegStatic) {
    return file;
  }

  const ext = path.extname(file.originalname || "") || (file.mimetype.startsWith("video/") ? ".mp4" : ".jpg");
  const id = crypto.randomBytes(8).toString("hex");
  const tmpIn = path.join(os.tmpdir(), `eng_in_${id}${ext}`);
  const tmpOut = path.join(os.tmpdir(), `eng_out_${id}${ext}`);

  try {
    await fs.writeFile(tmpIn, file.buffer);

    await new Promise<void>((resolve, reject) => {
      const cmd = ffmpeg(tmpIn).outputOptions(["-map_metadata", "-1"]);
      if (file.mimetype.startsWith("video/")) {
        cmd.outputOptions(["-c", "copy", "-movflags", "+faststart"]);
      } else {
        cmd.outputOptions(["-q:v", "2"]);
      }
      cmd
        .output(tmpOut)
        .on("end", () => resolve())
        .on("error", (err) => reject(err))
        .run();
    });

    const strippedBuffer = await fs.readFile(tmpOut);
    return {
      ...file,
      buffer: strippedBuffer,
      size: strippedBuffer.length,
    };
  } catch (err) {
    console.warn("Metadata strip fallback (returning original buffer):", err);
    return file;
  } finally {
    await fs.unlink(tmpIn).catch(() => {});
    await fs.unlink(tmpOut).catch(() => {});
  }
};
