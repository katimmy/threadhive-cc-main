import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import {
  fetchBookmarks as fetchBookmarksAPI,
  addBookmark as addBookmarkAPI,
  removeBookmark as removeBookmarkAPI,
} from '../services/bookmarkService';
import { handleApiError } from '../utils/handleApiError';

const initialState = {
  items: [],      // saved thread objects (for the Profile list)
  savedIds: [],   // thread id strings (membership check for buttons)
  loading: false,
  error: null,
};

// Fetch the current user's saved threads.
export const fetchBookmarks = createAsyncThunk(
  'bookmarks/fetchAll',
  async (_, { rejectWithValue }) => {
    try {
      return await fetchBookmarksAPI();
    } catch (err) {
      return rejectWithValue(handleApiError(err));
    }
  }
);

// Save a thread; resolves with the created (populated) bookmark.
export const addBookmarkThunk = createAsyncThunk(
  'bookmarks/add',
  async (threadId, { rejectWithValue }) => {
    try {
      return await addBookmarkAPI(threadId);
    } catch (err) {
      return rejectWithValue(handleApiError(err));
    }
  }
);

// Unsave a thread; resolves with the threadId so the reducer can filter it out.
export const removeBookmarkThunk = createAsyncThunk(
  'bookmarks/remove',
  async (threadId, { rejectWithValue }) => {
    try {
      await removeBookmarkAPI(threadId);
      return threadId;
    } catch (err) {
      return rejectWithValue(handleApiError(err));
    }
  }
);

const bookmarkSlice = createSlice({
  name: 'bookmarks',
  initialState,
  reducers: {
    clearBookmarks: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      // fetch
      .addCase(fetchBookmarks.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchBookmarks.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload.map((b) => b.thread);
        state.savedIds = action.payload.map((b) => b.thread._id);
      })
      .addCase(fetchBookmarks.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })

      // add
      .addCase(addBookmarkThunk.pending, (state) => {
        state.error = null;
      })
      .addCase(addBookmarkThunk.fulfilled, (state, action) => {
        const thread = action.payload.thread;
        if (!state.savedIds.includes(thread._id)) {
          state.items.unshift(thread);
          state.savedIds.unshift(thread._id);
        }
      })
      .addCase(addBookmarkThunk.rejected, (state, action) => {
        state.error = action.payload;
      })

      // remove
      .addCase(removeBookmarkThunk.pending, (state) => {
        state.error = null;
      })
      .addCase(removeBookmarkThunk.fulfilled, (state, action) => {
        const threadId = action.payload;
        state.items = state.items.filter((t) => t._id !== threadId);
        state.savedIds = state.savedIds.filter((id) => id !== threadId);
      })
      .addCase(removeBookmarkThunk.rejected, (state, action) => {
        state.error = action.payload;
      });
  },
});

export const { clearBookmarks } = bookmarkSlice.actions;
export default bookmarkSlice.reducer;
