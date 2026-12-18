import { redirect } from 'next/navigation';
import ProductFormPage from '../ProductFormPage';
import { resolveCurrentStoreVertical } from '@/lib/current-store';

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  if ((await resolveCurrentStoreVertical()) === 'service') redirect('/services');
  const { type } = await searchParams;
  return <ProductFormPage type={type === 'pos' ? 'pos' : 'store'} />;
}
