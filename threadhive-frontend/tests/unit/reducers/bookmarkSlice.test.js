import { describe, it, expect } from 'vitest';
import bookmarkReducer, {
  fetchBookmarks,
  addBookmarkThunk,
  removeBookmarkThunk,
  clearBookmarks,
} from '../../../src/reducers/bookmarkSlice';

const initialState = {
  items: [],
  savedIds: [],
  loading: false,
  error: null,
};

const threadA = { _id: 't1', title: 'Thread A' };
const threadB = { _id: 't2', title: 'Thread B' };

describe('bookmarkSlice', () => {
  describe('initial state', () => {
    it('has the correct initial state', () => {
      const state = bookmarkReducer(undefined, { type: 'unknown' });
      expect(state).toEqual(initialState);
    });
  });

  describe('clearBookmarks', () => {
    it('resets to initial state', () => {
      const previous = {
        items: [threadA],
        savedIds: ['t1'],
        loading: true,
        error: 'oops',
      };
      expect(bookmarkReducer(previous, clearBookmarks())).toEqual(initialState);
    });
  });

  describe('fetchBookmarks', () => {
    it('handles pending', () => {
      const state = bookmarkReducer(initialState, fetchBookmarks.pending());
      expect(state.loading).toBe(true);
      expect(state.error).toBeNull();
    });

    it('populates items and savedIds on fulfilled', () => {
      const payload = [
        { _id: 'b1', thread: threadA },
        { _id: 'b2', thread: threadB },
      ];
      const state = bookmarkReducer(
        initialState,
        fetchBookmarks.fulfilled(payload, '')
      );
      expect(state.loading).toBe(false);
      expect(state.items).toEqual([threadA, threadB]);
      expect(state.savedIds).toEqual(['t1', 't2']);
    });

    it('handles rejected', () => {
      const state = bookmarkReducer(
        initialState,
        fetchBookmarks.rejected(null, '', undefined, 'Failed to fetch bookmarks')
      );
      expect(state.loading).toBe(false);
      expect(state.error).toBe('Failed to fetch bookmarks');
    });
  });

  describe('addBookmarkThunk.fulfilled', () => {
    it('prepends the thread to items and savedIds', () => {
      const payload = { _id: 'b1', thread: threadA };
      const state = bookmarkReducer(
        initialState,
        addBookmarkThunk.fulfilled(payload, '', 't1')
      );
      expect(state.items).toEqual([threadA]);
      expect(state.savedIds).toEqual(['t1']);
    });

    it('does not duplicate an already-saved thread', () => {
      const previous = { items: [threadA], savedIds: ['t1'], loading: false, error: null };
      const payload = { _id: 'b1', thread: threadA };
      const state = bookmarkReducer(
        previous,
        addBookmarkThunk.fulfilled(payload, '', 't1')
      );
      expect(state.items).toHaveLength(1);
      expect(state.savedIds).toEqual(['t1']);
    });
  });

  describe('removeBookmarkThunk.fulfilled', () => {
    it('removes the thread from items and savedIds', () => {
      const previous = {
        items: [threadA, threadB],
        savedIds: ['t1', 't2'],
        loading: false,
        error: null,
      };
      const state = bookmarkReducer(
        previous,
        removeBookmarkThunk.fulfilled('t1', '', 't1')
      );
      expect(state.items).toEqual([threadB]);
      expect(state.savedIds).toEqual(['t2']);
    });
  });
});
