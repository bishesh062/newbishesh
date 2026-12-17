import { Compass } from 'lucide-react';
import { Button, EmptyState } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <div className="container-page py-16">
      <EmptyState icon={Compass} title="Page not found" description="The page you are looking for does not exist or has moved." action={<Button to="/">Go to the home page</Button>} />
    </div>
  );
}
