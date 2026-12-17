import { Consultation, NOTE_FIELDS } from './consultation.model.js';
import { Appointment } from '../appointments/appointment.model.js';
import { errors } from '../../common/errors.js';
import { notify } from '../notifications/notifications.service.js';

/** Notes can be started up to 30 minutes before the appointment time. */
const EARLY_START_MS = 30 * 60_000;

export function serializeConsultation(c, { includeAmendments = true } = {}) {
  const profile = c.practitionerProfile?._id ? c.practitionerProfile : null;
  return {
    id: String(c._id),
    appointmentId: String(c.appointment),
    status: c.status,
    ...Object.fromEntries(NOTE_FIELDS.map((f) => [f, c[f] ?? null])),
    vitals: c.vitals ?? null,
    followUpDate: c.followUpDate ?? null,
    finalizedAt: c.finalizedAt ?? null,
    doctor: profile ? { profileId: String(profile._id), displayName: profile.displayName, specialization: profile.specialization } : { profileId: String(c.practitionerProfile) },
    amendments: includeAmendments ? (c.amendments ?? []).map((a) => ({ at: a.at, reason: a.reason })) : undefined,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

async function appointmentForDoctor(doctorId, appointmentId) {
  const appointment = await Appointment.findOne({ _id: appointmentId, practitioner: doctorId }).lean();
  if (!appointment) throw errors.notFound('Appointment');
  return appointment;
}

/** Patients see only finalised notes; the doctor sees drafts too. */
export async function getForAppointment(userId, appointmentId) {
  const appointment = await Appointment.findById(appointmentId).select('patient practitioner').lean();
  if (!appointment) throw errors.notFound('Appointment');
  const isDoctor = String(appointment.practitioner) === String(userId);
  const isPatient = String(appointment.patient) === String(userId);
  if (!isDoctor && !isPatient) throw errors.notFound('Appointment');
  const c = await Consultation.findOne({ appointment: appointmentId }).populate('practitionerProfile', 'displayName specialization').lean();
  if (!c || (isPatient && !isDoctor && c.status !== 'finalized')) return { consultation: null, appointment, isDoctor };
  return { consultation: c, appointment, isDoctor };
}

export async function saveConsultation(doctorId, appointmentId, input) {
  const appointment = await appointmentForDoctor(doctorId, appointmentId);
  if (!['confirmed', 'completed'].includes(appointment.status)) {
    throw errors.invalidState('Notes can only be written for confirmed or completed appointments.');
  }
  if (Date.now() < appointment.startAt.getTime() - EARLY_START_MS) {
    throw errors.invalidState('Notes can be started from 30 minutes before the appointment.');
  }
  const { amendmentReason, ...changes } = input;
  let c = await Consultation.findOne({ appointment: appointmentId });
  if (!c) {
    c = new Consultation({
      appointment: appointmentId,
      patient: appointment.patient,
      practitioner: doctorId,
      practitionerProfile: appointment.practitionerProfile,
      organization: appointment.organization,
    });
  } else if (c.status === 'finalized') {
    if (!amendmentReason) throw errors.validation([{ path: 'amendmentReason', message: 'Explain why the finalised notes are being changed.' }]);
    const previous = Object.fromEntries([...NOTE_FIELDS, 'vitals', 'followUpDate'].filter((f) => f in changes).map((f) => [f, c.toObject()[f] ?? null]));
    c.amendments.push({ by: doctorId, reason: amendmentReason, previous });
  }
  for (const [k, v] of Object.entries(changes)) c.set(k, v);
  await c.save();
  return Consultation.findById(c._id).populate('practitionerProfile', 'displayName specialization').lean();
}

export async function finalizeConsultation(doctorId, appointmentId) {
  const appointment = await appointmentForDoctor(doctorId, appointmentId);
  const c = await Consultation.findOne({ appointment: appointmentId });
  if (!c) throw errors.notFound('Consultation notes');
  if (c.status === 'finalized') throw errors.invalidState('These notes are already finalised.');
  if (!c.chiefComplaint && !c.assessment && !c.plan) throw errors.validation([{ path: 'chiefComplaint', message: 'Add at least the reason for visit, assessment or plan before finalising.' }]);
  c.status = 'finalized';
  c.finalizedAt = new Date();
  await c.save();
  if (appointment.status === 'confirmed' && Date.now() >= appointment.startAt.getTime()) {
    await Appointment.updateOne(
      { _id: appointment._id, status: 'confirmed' },
      { $set: { status: 'completed', completedAt: new Date() }, $push: { history: { status: 'completed', by: doctorId, at: new Date() } } },
    );
  }
  await notify(appointment.patient, {
    category: 'appointment',
    type: 'consultation.finalized',
    title: 'Visit notes available',
    body: 'Your doctor has added notes from your appointment.',
    link: `/patient/appointments/${appointment._id}`,
    sensitive: true,
  });
  return Consultation.findById(c._id).populate('practitionerProfile', 'displayName specialization').lean();
}

/** Finalised notes for a patient (used for the patient's history and consented doctor access). */
export async function listForPatient(patientId, { limit = 50 } = {}) {
  const items = await Consultation.find({ patient: patientId, status: 'finalized' }).sort({ finalizedAt: -1 }).limit(limit).populate('practitionerProfile', 'displayName specialization').lean();
  return items.map((c) => serializeConsultation(c));
}
