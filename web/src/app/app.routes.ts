import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { Session } from './core/stores';

const signedIn: CanActivateFn = async (_r, state) => {
  const s = inject(Session);
  if (!s.loaded()) await s.refresh();
  return s.user() ? true : inject(Router).createUrlTree(['/login'], { queryParams: { next: state.url } });
};

const adminOnly: CanActivateFn = async (_r, state) => {
  const s = inject(Session);
  if (!s.loaded()) await s.refresh();
  return s.isAdmin() ? true : inject(Router).createUrlTree(['/login'], { queryParams: { next: state.url } });
};

const adminNotesRedirect: CanActivateFn = async () => {
  const s = inject(Session);
  const router = inject(Router);
  if (!s.loaded()) await s.refresh();
  return s.isAdmin()
    ? router.createUrlTree(['/admin'], { fragment: 'notes' })
    : router.createUrlTree(['/login'], { queryParams: { next: '/notes' } });
};

export const routes: Routes = [
  { path: '', title: 'Max — software engineer', loadComponent: () => import('./pages/home').then((m) => m.Home) },
  { path: 'blog', title: 'Writing — Max', loadComponent: () => import('./pages/pages').then((m) => m.Blog) },
  { path: 'blog/:slug', loadComponent: () => import('./pages/pages').then((m) => m.PostPage) },
  { path: 'login', title: 'Log in — Max', loadComponent: () => import('./pages/pages').then((m) => m.Login) },
  { path: 'account', title: 'Account — Max', canActivate: [signedIn], loadComponent: () => import('./pages/pages').then((m) => m.Account) },
  { path: 'admin', title: 'Admin — Max', canActivate: [adminOnly], loadComponent: () => import('./pages/admin').then((m) => m.Admin) },
  { path: 'notes', title: 'Notes — Max', canActivate: [adminNotesRedirect], loadComponent: () => import('./pages/admin').then((m) => m.Admin) },
  { path: 'time-machine', title: 'Back in time — Max', loadComponent: () => import('./pages/pages').then((m) => m.TimeMachine) },
  { path: 'privacy', title: 'Privacy — Max', loadComponent: () => import('./pages/pages').then((m) => m.Privacy) },
  { path: '**', title: '404 — Max', loadComponent: () => import('./pages/pages').then((m) => m.NotFound) },
];
