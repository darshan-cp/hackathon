import { AuthService } from './services/auth.service';

export function authAppInitializer(auth: AuthService): () => Promise<unknown> {
  return () => auth.refreshSession().toPromise();
}
