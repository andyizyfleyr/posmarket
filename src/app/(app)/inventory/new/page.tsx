import { redirect } from 'next/navigation';
import ProductFormPage from '../ProductFormPage';

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  return <ProductFormPage type={type === 'pos' ? 'pos' : 'store'} />;
}
