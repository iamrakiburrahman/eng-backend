import { Schema, model, Types } from "mongoose";

export interface IMediaReport {
  _id?: Types.ObjectId;
  media: Types.ObjectId;
  reportedBy: Types.ObjectId;
  reason: string;
  status: "open" | "resolved" | "dismissed";
  resolvedBy?: Types.ObjectId | null;
  resolvedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const mediaReportSchema = new Schema<IMediaReport>(
  {
    media: {
      type: Schema.Types.ObjectId,
      ref: "Media",
      required: true,
      index: true,
    },
    reportedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ["open", "resolved", "dismissed"],
      default: "open",
      index: true,
    },
    resolvedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

mediaReportSchema.index({ status: 1, createdAt: -1 });

export const MediaReport = model<IMediaReport>("MediaReport", mediaReportSchema);
