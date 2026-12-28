// Icon lookups for the vault (lucide-react, named imports only so they tree-shake).
import {
  Flame, Images, Sparkles, Film, Music, FileText, Package, File,
} from 'lucide-react';
import { kindOf } from './vaultUtils';

export const CATEGORY_ICON = {
  all: Flame,
  images: Images,
  gifs: Sparkles,
  videos: Film,
  audio: Music,
  docs: FileText,
  other: Package,
};

const KIND_ICON = {
  image: Images, gif: Sparkles, video: Film, audio: Music, pdf: FileText, text: FileText, other: File,
};
export const iconFor = (file) => KIND_ICON[kindOf(file)] || File;
