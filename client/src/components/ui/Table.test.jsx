import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable } from './Table.jsx';

const rows = [{ id: 'a', ref: 'RX-1' }, { id: 'b', ref: 'RX-2' }];
const columns = [{ key: 'ref', header: 'Reference' }];

describe('DataTable', () => {
  it('lets keyboard users open a row with a named button, and mouse users click the row', async () => {
    const open = vi.fn();
    const user = userEvent.setup();
    render(<DataTable caption="Orders" columns={columns} rows={rows} onRowClick={open} rowLabel={(r) => `order ${r.ref}`} />);

    await user.tab();
    expect(screen.getByRole('button', { name: 'Open order RX-1' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(open).toHaveBeenCalledTimes(1); // the button does not also trigger the row click
    expect(open).toHaveBeenLastCalledWith(rows[0]);

    await user.click(screen.getByText('RX-2'));
    expect(open).toHaveBeenLastCalledWith(rows[1]);
    expect(screen.getByRole('columnheader', { name: 'Open' })).toBeInTheDocument();
  });

  it('adds no extra column when rows are not clickable', () => {
    render(<DataTable columns={columns} rows={rows} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(1);
  });
});
