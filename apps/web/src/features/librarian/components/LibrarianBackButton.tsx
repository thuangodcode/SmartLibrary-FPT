import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import './LibrarianBackButton.css';

interface LibrarianBackButtonProps {
  label?: string;
  to?: string;
  onClick?: () => void;
}

export function LibrarianBackButton({ label = 'Quay lại', to, onClick }: LibrarianBackButtonProps) {
  const content = <><ArrowLeft size={15} aria-hidden="true" /><span>{label}</span></>;

  return (
    <div className="librarian-page-back-row">
      {to ? <Link className="librarian-page-back-button" to={to}>{content}</Link> : (
        <button type="button" className="librarian-page-back-button" onClick={onClick}>{content}</button>
      )}
    </div>
  );
}
