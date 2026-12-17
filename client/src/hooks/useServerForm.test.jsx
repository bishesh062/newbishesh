import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { useServerForm } from './useServerForm.js';

/** A form whose first save fails on the server with an error at a path that has no input. */
function Form({ hook, onSave }) {
  const { register, handleSubmit, setError, formState } = hook({ defaultValues: { province: '' } });
  const submit = async (values) => {
    if (onSave.mock.calls.length === 0) {
      onSave(values);
      setError('coverage.province', { type: 'server', message: 'Choose a province' }); // as applyServerErrors would
      return;
    }
    onSave(values);
  };
  return (
    <form onSubmit={handleSubmit(submit)}>
      <label>Province<input {...register('province')} /></label>
      {formState.errors.coverage?.province && <p>{formState.errors.coverage.province.message}</p>}
      <button type="submit">Save</button>
    </form>
  );
}

async function saveTwice(hook) {
  const onSave = vi.fn();
  render(<Form hook={hook} onSave={onSave} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Choose a province')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Province'), { target: { value: 'Bagmati' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await new Promise((r) => setTimeout(r, 50));
  return onSave;
}

describe('useServerForm', () => {
  it('lets the user submit again after a server error on a path without an input', async () => {
    const onSave = await saveTwice(useServerForm);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls[1][0]).toEqual({ province: 'Bagmati' });
    expect(screen.queryByText('Choose a province')).not.toBeInTheDocument();
  });

  it('(plain useForm keeps such an error and blocks the second submit — the bug this prevents)', async () => {
    const onSave = await saveTwice(useForm);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
