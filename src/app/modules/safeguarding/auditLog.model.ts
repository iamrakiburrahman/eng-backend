import { Schema, model, Types } from "mongoose";

export enum AUDIT_ACTION {
  TROPHY_AWARDED = "TROPHY_AWARDED",
  TROPHY_REVOKED = "TROPHY_REVOKED",
  CONSENT_UPDATED = "CONSENT_UPDATED",
  MEDIA_APPROVED = "MEDIA_APPROVED",
  MEDIA_DECLINED = "MEDIA_DECLINED",
  MEDIA_UNDO = "MEDIA_UNDO",
  MEDIA_REPORTED = "MEDIA_REPORTED",
}

export interface IAuditLog {
  _id?: Types.ObjectId;
  action: AUDIT_ACTION;
  actor: Types.ObjectId;
  targetUser?: Types.ObjectId | null;
  targetId?: Types.ObjectId | null;
  targetModel?: string;
  metadata?: Record<string, any>;
  createdAt?: Date;
  updatedAt?: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    action: {
      type: String,
      enum: Object.values(AUDIT_ACTION),
      required: true,
      index: true,
    },
    actor: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    targetUser: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    targetId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    targetModel: {
      type: String,
      default: "",
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });

export const AuditLog = model<IAuditLog>("AuditLog", auditLogSchema);
