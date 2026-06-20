import mongoose from "mongoose";
import Bookmark from "../models/Bookmark.js";
import Thread from "../models/Thread.js";
import { createAppError } from "../utils/createAppError.js";

// Populate the saved thread along with its author + subreddit so the saved
// list renders the same data a feed card needs.
const THREAD_POPULATE = {
  path: "thread",
  populate: [
    { path: "author", select: "name" },
    { path: "subreddit", select: "name description" },
  ],
};

export const createBookmark = async (userId, threadId) => {
  if (!mongoose.isValidObjectId(threadId)) {
    throw createAppError("Thread not found", 404);
  }

  const thread = await Thread.findById(threadId);
  if (!thread) {
    throw createAppError("Thread not found", 404);
  }

  // Already saved → idempotent, return the existing bookmark.
  const existing = await Bookmark.findOne({
    user: userId,
    thread: threadId,
  }).populate(THREAD_POPULATE);
  if (existing) {
    return { bookmark: existing, created: false };
  }

  try {
    const created = await Bookmark.create({ user: userId, thread: threadId });
    const bookmark = await Bookmark.findById(created._id).populate(
      THREAD_POPULATE,
    );
    return { bookmark, created: true };
  } catch (err) {
    // Lost a concurrent-save race; the unique index rejected the duplicate.
    if (err.code === 11000) {
      const bookmark = await Bookmark.findOne({
        user: userId,
        thread: threadId,
      }).populate(THREAD_POPULATE);
      return { bookmark, created: false };
    }
    throw err;
  }
};

export const removeBookmark = async (userId, threadId) => {
  if (!mongoose.isValidObjectId(threadId)) {
    throw createAppError("Bookmark not found", 404);
  }

  const deleted = await Bookmark.findOneAndDelete({
    user: userId,
    thread: threadId,
  });
  if (!deleted) {
    throw createAppError("Bookmark not found", 404);
  }
  return deleted;
};

export const fetchUserBookmarks = async (userId) => {
  const bookmarks = await Bookmark.find({ user: userId })
    .populate(THREAD_POPULATE)
    .sort({ createdAt: -1 });

  // Drop orphans whose underlying thread has been deleted.
  return bookmarks.filter((bookmark) => bookmark.thread != null);
};
