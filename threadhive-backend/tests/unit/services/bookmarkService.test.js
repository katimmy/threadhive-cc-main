import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createBookmark,
  removeBookmark,
  fetchUserBookmarks,
} from '../../../src/services/bookmarkService.js';
import Bookmark from '../../../src/models/Bookmark.js';
import Thread from '../../../src/models/Thread.js';

// Mock the models
vi.mock('../../../src/models/Bookmark.js');
vi.mock('../../../src/models/Thread.js');

const USER_ID = '507f1f77bcf86cd799439011';
const THREAD_ID = '507f1f77bcf86cd799439012';
const BOOKMARK_ID = '507f1f77bcf86cd799439013';

// Helper: a query stub whose .populate resolves to `value`.
const populateResolving = (value) => ({
  populate: vi.fn().mockResolvedValue(value),
});

describe('bookmarkService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('createBookmark', () => {
    it('creates and returns a populated bookmark for a valid thread (created: true)', async () => {
      const populated = {
        _id: BOOKMARK_ID,
        user: USER_ID,
        thread: { _id: THREAD_ID, title: 'Hi' },
      };

      Thread.findById = vi.fn().mockResolvedValue({ _id: THREAD_ID });
      Bookmark.findOne = vi.fn().mockReturnValue(populateResolving(null));
      Bookmark.create = vi.fn().mockResolvedValue({ _id: BOOKMARK_ID });
      Bookmark.findById = vi.fn().mockReturnValue(populateResolving(populated));

      const result = await createBookmark(USER_ID, THREAD_ID);

      expect(Thread.findById).toHaveBeenCalledWith(THREAD_ID);
      expect(Bookmark.create).toHaveBeenCalledWith({
        user: USER_ID,
        thread: THREAD_ID,
      });
      expect(result).toEqual({ bookmark: populated, created: true });
    });

    it('throws 404 when the thread does not exist', async () => {
      Thread.findById = vi.fn().mockResolvedValue(null);

      await expect(createBookmark(USER_ID, THREAD_ID)).rejects.toMatchObject({
        message: 'Thread not found',
        statusCode: 404,
      });
      expect(Bookmark.create).not.toHaveBeenCalled();
    });

    it('throws 404 for a malformed threadId (no CastError 500)', async () => {
      await expect(createBookmark(USER_ID, 'not-an-id')).rejects.toMatchObject({
        message: 'Thread not found',
        statusCode: 404,
      });
      expect(Thread.findById).not.toHaveBeenCalled();
    });

    it('returns the existing bookmark without creating a duplicate (created: false)', async () => {
      const existing = {
        _id: BOOKMARK_ID,
        user: USER_ID,
        thread: { _id: THREAD_ID, title: 'Hi' },
      };

      Thread.findById = vi.fn().mockResolvedValue({ _id: THREAD_ID });
      Bookmark.findOne = vi.fn().mockReturnValue(populateResolving(existing));
      Bookmark.create = vi.fn();

      const result = await createBookmark(USER_ID, THREAD_ID);

      expect(result).toEqual({ bookmark: existing, created: false });
      expect(Bookmark.create).not.toHaveBeenCalled();
    });

    it('recovers from an E11000 duplicate-key race by returning the existing bookmark', async () => {
      const existing = {
        _id: BOOKMARK_ID,
        user: USER_ID,
        thread: { _id: THREAD_ID, title: 'Hi' },
      };

      Thread.findById = vi.fn().mockResolvedValue({ _id: THREAD_ID });
      Bookmark.findOne = vi
        .fn()
        .mockReturnValueOnce(populateResolving(null)) // pre-check: not saved yet
        .mockReturnValueOnce(populateResolving(existing)); // post-race re-fetch
      Bookmark.create = vi.fn().mockRejectedValue({ code: 11000 });

      const result = await createBookmark(USER_ID, THREAD_ID);

      expect(result).toEqual({ bookmark: existing, created: false });
    });
  });

  describe('removeBookmark', () => {
    it('deletes and returns the bookmark', async () => {
      const deleted = { _id: BOOKMARK_ID, user: USER_ID, thread: THREAD_ID };
      Bookmark.findOneAndDelete = vi.fn().mockResolvedValue(deleted);

      const result = await removeBookmark(USER_ID, THREAD_ID);

      expect(Bookmark.findOneAndDelete).toHaveBeenCalledWith({
        user: USER_ID,
        thread: THREAD_ID,
      });
      expect(result).toBe(deleted);
    });

    it('throws 404 when no matching bookmark exists', async () => {
      Bookmark.findOneAndDelete = vi.fn().mockResolvedValue(null);

      await expect(removeBookmark(USER_ID, THREAD_ID)).rejects.toMatchObject({
        message: 'Bookmark not found',
        statusCode: 404,
      });
    });
  });

  describe('fetchUserBookmarks', () => {
    it('scopes by user, sorts newest first, and excludes orphaned (null-thread) entries', async () => {
      const populate = vi.fn();
      const sort = vi.fn().mockResolvedValue([
        { _id: 'b1', thread: { _id: THREAD_ID, title: 'Kept' } },
        { _id: 'b2', thread: null }, // orphan: underlying thread deleted
      ]);
      populate.mockReturnValue({ sort });
      Bookmark.find = vi.fn().mockReturnValue({ populate });

      const result = await fetchUserBookmarks(USER_ID);

      expect(Bookmark.find).toHaveBeenCalledWith({ user: USER_ID });
      expect(sort).toHaveBeenCalledWith({ createdAt: -1 });
      expect(result).toHaveLength(1);
      expect(result[0]._id).toBe('b1');
    });
  });
});
