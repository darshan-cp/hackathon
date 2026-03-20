import { ThemeService } from './services/theme.service';

export function themeInitializer(theme: ThemeService): () => void {
  return () => {
    theme.initFromStorage();
  };
}
