import type { SearchService } from '../types';
import { searchCandidates } from './candidates';
import { searchKeyword } from './keyword';
import type { SearchServiceDeps } from './keyword';

export const createSearchService = (deps: SearchServiceDeps): SearchService => ({
  search: (input) => {
    const { mode = 'keyword' } = input;
    switch (mode) {
      case 'keyword':
        return searchKeyword(deps, input);
      case 'semantic':
      case 'hybrid':
        return searchCandidates(deps, mode, input);
      default: {
        const _exhaustive: never = mode;
        return _exhaustive;
      }
    }
  },
});
