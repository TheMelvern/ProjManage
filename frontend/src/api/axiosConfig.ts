import axios from 'axios';

// Keep the API origin configurable in Vite environments.
const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }
});

axiosInstance.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');

    if (token) config.headers.Authorization = `Bearer ${token}`;

    if (config.data instanceof FormData) {
      delete config.headers['Content-Type'];
    }

    return config;
  },
  (error) => Promise.reject(error)
);

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    // These exact POST responses reject a credential change after AuthGuard
    // accepted the current session. Preserve that session so the form can recover.
    // Missing/revoked-token responses still follow the existing logout path.
    const passwordValidation = error.config?.method === 'post' &&
      error.config?.url === '/profile/change-password' &&
      ['Current password is incorrect', 'New password must differ from your current password']
        .includes(error.response?.data?.message);
    if (error.response?.status === 401 && !passwordValidation) {
      ['access_token', 'user'].forEach((key) => localStorage.removeItem(key));
      if (window.location.hash !== '#/login') {
        window.location.hash = '#/login';
      }
    }
    return Promise.reject(error);
  }
);

export default axiosInstance;
