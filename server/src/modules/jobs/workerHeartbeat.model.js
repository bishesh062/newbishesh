/**
 * Each job worker reports in regularly, so the system status page can tell whether background
 * work (emails, push, reminders) is actually being processed — also when workers run as
 * separate processes. Records of workers that stopped reporting expire after a day.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const heartbeatSchema = new Schema({
  workerId: { type: String, required: true, unique: true },
  hostname: String,
  pid: Number,
  startedAt: Date,
  lastTickAt: { type: Date, required: true },
});

heartbeatSchema.index({ lastTickAt: 1 }, { expireAfterSeconds: 24 * 3600 });

export const WorkerHeartbeat = mongoose.model('WorkerHeartbeat', heartbeatSchema);
