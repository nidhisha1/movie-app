import path from 'node:path';
import type { Config } from '../config.js';
import type { SourceSpec } from '../types.js';
import { ReplaySource, resolveReplayPath } from './ReplaySource.js';
import type { TranscriptSource } from './TranscriptSource.js';

export class SourceUnavailableError extends Error {}
export class InvalidSourceError extends Error {}

export interface SourceFactoryDeps { config: Config; baseDir?: string }

export function createSource(spec: SourceSpec, deps: SourceFactoryDeps): TranscriptSource {
  switch (spec.type) {
    case 'replay': {
      const dir = path.resolve(deps.baseDir ?? process.cwd(), deps.config.replay.dir);
      let filePath: string;
      try {
        filePath = resolveReplayPath(dir, spec.file);
      } catch (e) {
        throw new InvalidSourceError((e as Error).message);
      }
      return new ReplaySource({ filePath, speed: spec.speed ?? deps.config.replay.defaultSpeed });
    }
    case 'mic':
      throw new SourceUnavailableError('Local microphone source is not available yet (Phase 2)');
    case 'recall':
      throw new SourceUnavailableError('Webex meeting source is not available yet (Phase 3)');
  }
}
