import { PageHeader } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { AdminOverviewWidgets } from './AdminOverviewWidgets.jsx';

export default function AdminOverviewPage() {
  useDocumentTitle('Administration');
  return (
    <div className="space-y-6">
      <PageHeader title="Administration" description="Verification queue, platform activity and content management." />
      <AdminOverviewWidgets />
    </div>
  );
}
