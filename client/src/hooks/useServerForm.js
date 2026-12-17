import { useForm } from 'react-hook-form';

/**
 * react-hook-form's useForm, but handleSubmit clears every error before validating.
 *
 * Errors copied from the server (applyServerErrors) can sit on paths that have no input of their
 * own: a list, a nested object the form edits through differently named fields. react-hook-form
 * re-checks only its registered inputs on submit, so such an error would never clear and would
 * block every later submit. Client-side errors are recomputed during handleSubmit anyway, and the
 * server reports its errors again if they still apply.
 */
export function useServerForm(options) {
  const form = useForm(options);
  const { handleSubmit, clearErrors } = form;
  return {
    ...form,
    handleSubmit: (onValid, onInvalid) => (event) => {
      clearErrors();
      return handleSubmit(onValid, onInvalid)(event);
    },
  };
}
