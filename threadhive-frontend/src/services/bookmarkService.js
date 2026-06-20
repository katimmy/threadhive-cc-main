import axiosInstance from '../api/axiosInstance.js';
import { BOOKMARK_API } from '../config/apiConfig.js';

const getAuthHeaders = () => {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export const fetchBookmarks = async () => {
  const res = await axiosInstance.get(BOOKMARK_API.GET_ALL, {
    headers: getAuthHeaders(),
  });
  return res.data.data;
};

export const addBookmark = async (threadId) => {
  const res = await axiosInstance.post(
    BOOKMARK_API.CREATE,
    { threadId },
    { headers: getAuthHeaders() }
  );
  return res.data.data;
};

export const removeBookmark = async (threadId) => {
  const res = await axiosInstance.delete(BOOKMARK_API.DELETE(threadId), {
    headers: getAuthHeaders(),
  });
  return res.data.data;
};
