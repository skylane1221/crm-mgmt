import type { DataMode } from '../../lib/env';
import type { IWorkspaceRepositories } from './interfaces/IWorkspaceRepositories';
import { demoWorkspaceRepositories } from './demo/DemoWorkspaceRepositories';
import { supabaseWorkspaceRepositories } from './supabase/SupabaseWorkspaceRepositories';

/**
 * Selects the active data repository strictly from validated runtime mode.
 * Production ('supabase') never falls back silently to demo fixtures.
 */
export function getWorkspaceRepositories(mode: DataMode): IWorkspaceRepositories {
  return mode === 'supabase'
    ? supabaseWorkspaceRepositories
    : demoWorkspaceRepositories;
}
