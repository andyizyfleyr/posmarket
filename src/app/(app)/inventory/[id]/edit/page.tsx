import { redirect } from 'next/navigation';
import ProductFormPage from '../../ProductFormPage';

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductFormPage id={id} />;
}
