import { Injectable } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanActivate,
  Router,
  UrlTree,
} from '@angular/router';
import { AuthService } from '../services/auth.service';
import type { UserRole } from '../models';

/**
 * Route `data: { roles: ['admin'] }` — user must be authenticated and have one of the roles.
 */
@Injectable({
  providedIn: 'root',
})
export class RoleGuard implements CanActivate {
  constructor(private auth: AuthService, private router: Router) {}

  canActivate(route: ActivatedRouteSnapshot): boolean | UrlTree {
    if (!this.auth.isAuthenticated()) {
      return this.router.createUrlTree(['/login']);
    }
    const allowed = route.data.roles as UserRole[] | undefined;
    if (!allowed?.length) {
      return true;
    }
    const role = this.auth.currentUser?.role;
    if (role && allowed.includes(role)) {
      return true;
    }
    return this.router.createUrlTree(['/dashboard']);
  }
}
