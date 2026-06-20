import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getBookmarks,
  addBookmark,
  deleteBookmark,
} from '../../../src/controllers/bookmarkController.js';
import * as bookmarkService from '../../../src/services/bookmarkService.js';

// Mock the bookmark service
vi.mock('../../../src/services/bookmarkService.js');

describe('bookmarkController', () => {
  let req, res;

  beforeEach(() => {
    vi.clearAllMocks();

    req = {
      params: {},
      body: {},
      user: { userId: 'user123' },
    };

    res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };
  });

  describe('getBookmarks', () => {
    it('returns the bookmarks envelope and delegates to the service', async () => {
      const mockBookmarks = [{ _id: 'b1', thread: { _id: 't1' } }];
      bookmarkService.fetchUserBookmarks = vi
        .fn()
        .mockResolvedValue(mockBookmarks);

      await getBookmarks(req, res);

      expect(bookmarkService.fetchUserBookmarks).toHaveBeenCalledWith('user123');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: 'Bookmarks fetched successfully',
        data: mockBookmarks,
      });
    });
  });

  describe('addBookmark', () => {
    it('returns 400 when threadId is missing', async () => {
      req.body = {};

      await expect(addBookmark(req, res)).rejects.toMatchObject({
        message: 'threadId is required',
        statusCode: 400,
      });
      expect(bookmarkService.createBookmark).not.toHaveBeenCalled();
    });

    it('returns 201 with the created envelope for a new bookmark', async () => {
      req.body = { threadId: 't1' };
      const bookmark = { _id: 'b1', thread: { _id: 't1' } };
      bookmarkService.createBookmark = vi
        .fn()
        .mockResolvedValue({ bookmark, created: true });

      await addBookmark(req, res);

      expect(bookmarkService.createBookmark).toHaveBeenCalledWith('user123', 't1');
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: 'Thread bookmarked successfully',
        data: bookmark,
      });
    });

    it('returns 200 with the idempotent message when already bookmarked', async () => {
      req.body = { threadId: 't1' };
      const bookmark = { _id: 'b1', thread: { _id: 't1' } };
      bookmarkService.createBookmark = vi
        .fn()
        .mockResolvedValue({ bookmark, created: false });

      await addBookmark(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: 'Thread already bookmarked',
        data: bookmark,
      });
    });
  });

  describe('deleteBookmark', () => {
    it('returns the removal envelope and delegates to the service', async () => {
      req.params = { threadId: 't1' };
      const deleted = { _id: 'b1', user: 'user123', thread: 't1' };
      bookmarkService.removeBookmark = vi.fn().mockResolvedValue(deleted);

      await deleteBookmark(req, res);

      expect(bookmarkService.removeBookmark).toHaveBeenCalledWith('user123', 't1');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: 'Bookmark removed successfully',
        data: deleted,
      });
    });
  });
});
