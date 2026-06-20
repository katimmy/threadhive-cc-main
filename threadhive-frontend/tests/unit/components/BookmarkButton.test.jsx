import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import BookmarkButton from '../../../src/components/Shared/BookmarkButton';

// Mock the thunks so a click dispatches an identifiable plain action (no network).
vi.mock('../../../src/reducers/bookmarkSlice', () => ({
  addBookmarkThunk: vi.fn((id) => ({ type: 'bookmarks/add', payload: id })),
  removeBookmarkThunk: vi.fn((id) => ({ type: 'bookmarks/remove', payload: id })),
}));

import {
  addBookmarkThunk,
  removeBookmarkThunk,
} from '../../../src/reducers/bookmarkSlice';

const makeStore = (savedIds) =>
  configureStore({
    reducer: { bookmarks: () => ({ savedIds }) },
  });

const renderButton = (savedIds, threadId = 't1') => {
  const store = makeStore(savedIds);
  vi.spyOn(store, 'dispatch');
  const utils = render(
    <Provider store={store}>
      <BookmarkButton threadId={threadId} />
    </Provider>
  );
  return { store, ...utils };
};

describe('BookmarkButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the empty (unsaved) state when the thread is not in savedIds', () => {
    renderButton([], 't1');
    const button = screen.getByRole('button', { name: 'Save thread' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button.querySelector('.bi-bookmark')).toBeTruthy();
    expect(button.querySelector('.bi-bookmark-fill')).toBeFalsy();
  });

  it('renders the filled (saved) state when the thread is in savedIds', () => {
    renderButton(['t1'], 't1');
    const button = screen.getByRole('button', { name: 'Unsave thread' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button.querySelector('.bi-bookmark-fill')).toBeTruthy();
  });

  it('dispatches addBookmarkThunk when clicked while unsaved', async () => {
    renderButton([], 't1');
    await userEvent.click(screen.getByRole('button', { name: 'Save thread' }));
    expect(addBookmarkThunk).toHaveBeenCalledWith('t1');
    expect(removeBookmarkThunk).not.toHaveBeenCalled();
  });

  it('dispatches removeBookmarkThunk when clicked while saved', async () => {
    renderButton(['t1'], 't1');
    await userEvent.click(screen.getByRole('button', { name: 'Unsave thread' }));
    expect(removeBookmarkThunk).toHaveBeenCalledWith('t1');
    expect(addBookmarkThunk).not.toHaveBeenCalled();
  });
});
