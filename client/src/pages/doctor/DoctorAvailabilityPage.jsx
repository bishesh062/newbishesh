import { useFieldArray } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, Card, ErrorState, LoadingBlock, PageHeader, SelectField, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { DAY_NAMES, doctorsApi } from '../../services/doctors.js';
import { applyServerErrors, errorAt } from '../../utils/validation.js';

export default function DoctorAvailabilityPage() {
  useDocumentTitle('Availability');
  const query = useQuery({ queryKey: ['doctor-me'], queryFn: doctorsApi.me });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  return <AvailabilityForm profile={query.data} />;
}

function AvailabilityForm({ profile }) {
  const queryClient = useQueryClient();
  const { register, control, handleSubmit, setError, formState } = useServerForm({
    defaultValues: {
      availability: profile.availability.map((s) => ({ ...s, organization: s.organization ?? '' })),
      timeOff: profile.timeOff.map((t) => ({ from: t.from.slice(0, 10), to: t.to.slice(0, 10), reason: t.reason ?? '' })),
    },
  });
  const sessions = useFieldArray({ control, name: 'availability' });
  const timeOff = useFieldArray({ control, name: 'timeOff' });
  const mutation = useMutation({
    mutationFn: doctorsApi.setAvailability,
    onSuccess: (data) => queryClient.setQueryData(['doctor-me'], data),
  });
  const locations = [{ value: '', label: 'My own practice' }, ...profile.affiliations.map((a) => ({ value: a.organization.id, label: a.organization.name }))];
  const e = formState.errors;

  const onSubmit = (v) => {
    const body = {
      availability: v.availability.map((s) => ({
        dayOfWeek: Number(s.dayOfWeek),
        startTime: s.startTime,
        endTime: s.endTime,
        slotMinutes: Number(s.slotMinutes),
        mode: s.mode,
        ...(s.organization ? { organization: s.organization } : {}),
      })),
      timeOff: v.timeOff.map((t) => ({ from: t.from, to: t.to, ...(t.reason ? { reason: t.reason } : {}) })),
    };
    mutation.mutate(body, { onError: (err) => applyServerErrors(err, setError) });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="mx-auto max-w-4xl space-y-6" noValidate>
      <PageHeader
        title="Availability"
        description="Patients can request appointments only in these weekly sessions. Times are in Nepal time (Asia/Kathmandu)."
        actions={<Button type="submit" loading={mutation.isPending}>Save schedule</Button>}
      />
      {mutation.isSuccess && <Alert tone="success">Schedule saved.</Alert>}
      {mutation.isError && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}
      {profile.verificationStatus !== 'verified' && <Alert tone="info">You can prepare your schedule now; patients can book only after you are verified.</Alert>}

      <Card title="Weekly sessions" actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => sessions.append({ dayOfWeek: 0, startTime: '09:00', endTime: '13:00', slotMinutes: 20, mode: 'in_person', organization: '' })}>Add session</Button>}>
        {sessions.fields.length === 0 && <p className="text-sm text-slate-600">No sessions yet. Add the days and hours you see patients.</p>}
        <div className="space-y-4">
          {sessions.fields.map((field, i) => (
            <div key={field.id} className="grid items-end gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-[1fr_7rem_7rem_7rem_1fr_1.4fr_auto]">
              <SelectField label="Day" options={DAY_NAMES.map((d, idx) => ({ value: idx, label: d }))} {...register(`availability.${i}.dayOfWeek`)} />
              <TextField label="From" type="time" {...register(`availability.${i}.startTime`)} error={errorAt(e, `availability.${i}.startTime`)} />
              <TextField label="To" type="time" {...register(`availability.${i}.endTime`)} error={errorAt(e, `availability.${i}.endTime`)} />
              <SelectField label="Slot" options={[10, 15, 20, 30, 45, 60].map((m) => ({ value: m, label: `${m} min` }))} {...register(`availability.${i}.slotMinutes`)} />
              <SelectField label="Mode" options={[{ value: 'in_person', label: 'In person' }, { value: 'online', label: 'Online' }]} {...register(`availability.${i}.mode`)} />
              <SelectField label="Location" options={locations} {...register(`availability.${i}.organization`)} />
              <Button variant="ghost" icon={Trash2} aria-label="Remove session" onClick={() => sessions.remove(i)} />
            </div>
          ))}
        </div>
        {errorAt(e, 'availability') && <p className="mt-2 text-sm text-red-700">{errorAt(e, 'availability')}</p>}
      </Card>

      <Card title="Time off" description="No appointments can be booked on these dates." actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => timeOff.append({ from: '', to: '', reason: '' })}>Add time off</Button>}>
        {timeOff.fields.length === 0 && <p className="text-sm text-slate-600">No time off planned.</p>}
        <div className="space-y-3">
          {timeOff.fields.map((field, i) => (
            <div key={field.id} className="grid items-end gap-3 sm:grid-cols-[10rem_10rem_1fr_auto]">
              <TextField label="From" type="date" {...register(`timeOff.${i}.from`)} error={errorAt(e, `timeOff.${i}.from`)} />
              <TextField label="To" type="date" {...register(`timeOff.${i}.to`)} error={errorAt(e, `timeOff.${i}.to`)} />
              <TextField label="Reason (private)" {...register(`timeOff.${i}.reason`)} />
              <Button variant="ghost" icon={Trash2} aria-label="Remove time off" onClick={() => timeOff.remove(i)} />
            </div>
          ))}
        </div>
      </Card>
    </form>
  );
}
