import type { Category } from "../../../../../shared/types/category";

export type CategoryFormMode = "create" | "edit";

export interface CategoryFormData {
  name: string;
  description: string;
  icon: string;
  image: File | null;
  isActive: boolean;
  sortOrder: number;
}

export interface CategoryFormModalProps {
  isOpen: boolean;
  mode: CategoryFormMode;
  category?: Category | null;
  onClose: () => void;
  onSubmit: (data: CategoryFormData) => void;
}