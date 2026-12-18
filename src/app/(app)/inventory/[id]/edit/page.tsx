import { redirect } from 'next/navigation';
import ProductFormPage from '../../ProductFormPage';
import { resolveCurrentStoreVertical } from '@/lib/current-store';

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  if ((await resolveCurrentStoreVertical()) === 'service') redirect('/services');
  const { id } = await params;
  return <ProductFormPage id={id} />;
}
