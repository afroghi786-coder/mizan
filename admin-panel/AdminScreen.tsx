import { displayDate, displayDateOnly } from '../lib-date';
import AdminPanel from './AdminPanel';
export default function AdminScreen({ showToast }: any) {
  return <AdminPanel showToast={showToast} />;
}
