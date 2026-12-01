/* global Buffer */
import NetInfo from '@react-native-community/netinfo';
import axios from 'axios';
import React, { useContext } from 'react';
import { NativeModules } from 'react-native';
import renderer, { act } from 'react-test-renderer';

import { SessionProvider, AuthContext } from '../context/AuthContext';
import { clearOfflineContext } from '../realm/context';
import { SessionExpiredError } from '../utils/session';

const instance = 'http://127.0.0.1:18080';

const expiredToken = () =>
  'x.' + Buffer.from(JSON.stringify({ exp: 1 })).toString('base64') + '.x';

const validToken = () =>
  'x.' +
  Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 300 })
  ).toString('base64') +
  '.x';

let mockGeneration = 1;
let mockTokenValue = expiredToken();
let mockStorageValues = {
  user: { id: 1, companyIds: [1] },
  selected_company: 1,
  instance,
};

jest.mock('axios');
jest.mock('react-native-blob-util', () => ({}));
jest.mock('@react-native-community/netinfo', () => ({
  fetch: jest.fn(async () => ({
    isConnected: true,
    isInternetReachable: true,
  })),
  addEventListener: jest.fn(() => () => {}),
}));
jest.mock('../context/useStorageState', () => ({
  useStorageState: (key, fallback) => {
    const React = require('react');
    const initial =
      key === 'access_token'
        ? mockTokenValue
        : Object.prototype.hasOwnProperty.call(mockStorageValues, key)
          ? mockStorageValues[key]
          : fallback;
    return React.useState(initial);
  },
}));
jest.mock('../realm/useRealm', () => ({}));
jest.mock('../realm/context', () => ({
  clearOfflineContext: jest.fn(),
  currentOfflinePath: jest.fn(() => 'test.realm'),
  selectOfflineContext: jest.fn(async () => 'test.realm'),
}));
jest.mock('../utils/sessionRequests', () => ({
  allowSessionRequests: jest.fn(),
  cancelSessionRequests: jest.fn(async () => {}),
  isCurrentSession: (value) => value === mockGeneration,
  sessionGeneration: () => mockGeneration,
}));
jest.mock('../state/state', () => ({
  useSelectedFarmerState: () => ({ setSelectedFarmer: jest.fn() }),
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key) => {
    if (key === 'user') return JSON.stringify({ id: 1, companyIds: [1] });
    if (key === 'instance') return JSON.stringify(instance);
    return null;
  }),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

async function renderProvider() {
  let context;
  const Capture = () => {
    context = useContext(AuthContext);
    return null;
  };
  let tree;
  await act(async () => {
    tree = renderer.create(
      <SessionProvider>
        <Capture />
      </SessionProvider>
    );
  });
  return { tree, context: () => context };
}

function refreshResponse(token) {
  return {
    headers: {
      'set-cookie': [`inatrace-accessToken=${token}; Path=/; HttpOnly`],
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGeneration = 1;
  mockTokenValue = expiredToken();
  mockStorageValues = {
    user: { id: 1, companyIds: [1] },
    selected_company: 1,
    instance,
  };
  NativeModules.ServerTransport = { clearCookies: jest.fn(async () => {}) };
  axios.request.mockResolvedValue({ data: { status: 'OK' } });
});

test('renews an expired token before sending the request', async () => {
  const next = validToken();
  axios.post.mockResolvedValueOnce(refreshResponse(next));
  const { tree, context } = await renderProvider();

  let response;
  await act(async () => {
    response = await context().makeRequest({
      url: '/api/company/userCustomers/add/1',
      method: 'POST',
      body: {},
    });
  });

  expect(response).toEqual({ data: { status: 'OK' } });
  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.post).toHaveBeenCalledWith(
    `${instance}/api/user/refresh_authentication`
  );
  expect(axios.request).toHaveBeenCalledTimes(1);
  expect(context().accessToken).toBe(next);
  expect(context().sessionState).toBe('authenticated');
  expect(NativeModules.ServerTransport.clearCookies).not.toHaveBeenCalled();
  expect(clearOfflineContext).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
});

test('shares one refresh between concurrent requests', async () => {
  axios.post.mockResolvedValueOnce(refreshResponse(validToken()));
  const { tree, context } = await renderProvider();

  await act(async () => {
    await Promise.all([
      context().makeRequest({ url: '/api/a', method: 'GET' }),
      context().makeRequest({ url: '/api/b', method: 'GET' }),
    ]);
  });

  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.request).toHaveBeenCalledTimes(2);
  await act(async () => tree.unmount());
});

test('keeps the queue and state when the refresh is rejected', async () => {
  axios.post.mockRejectedValueOnce({ response: { status: 401 } });
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  const { tree, context } = await renderProvider();

  let error;
  await act(async () => {
    try {
      await context().makeRequest({
        url: '/api/company/userCustomers/add/1',
        method: 'POST',
        body: {},
      });
    } catch (caught) {
      error = caught;
    }
  });

  expect(error).toBeInstanceOf(SessionExpiredError);
  expect(axios.request).not.toHaveBeenCalled();
  expect(context().sessionState).toBe('expired');
  expect(context().user).toEqual({ id: 1, companyIds: [1] });
  expect(NativeModules.ServerTransport.clearCookies).not.toHaveBeenCalled();
  expect(clearOfflineContext).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
  errorLog.mockRestore();
});

test('renews after a 401 from the server and retries once', async () => {
  mockTokenValue = validToken();
  const next = validToken();
  axios.request
    .mockRejectedValueOnce({ response: { status: 401 } })
    .mockResolvedValueOnce({ data: { status: 'OK' } });
  axios.post.mockResolvedValueOnce(refreshResponse(next));
  const { tree, context } = await renderProvider();

  let response;
  await act(async () => {
    response = await context().makeRequest({
      url: '/api/company/userCustomers/add/1',
      method: 'POST',
      body: {},
    });
  });

  expect(response).toEqual({ data: { status: 'OK' } });
  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.request).toHaveBeenCalledTimes(2);
  expect(context().accessToken).toBe(next);
  await act(async () => tree.unmount());
});

test('does not mark the session expired when the refresh fails on the network', async () => {
  const networkError = { code: 'ERR_NETWORK', message: 'Network Error' };
  axios.post.mockRejectedValueOnce(networkError);
  const { tree, context } = await renderProvider();

  let error;
  await act(async () => {
    try {
      await context().makeRequest({ url: '/api/a', method: 'GET' });
    } catch (caught) {
      error = caught;
    }
  });

  expect(error).toBe(networkError);
  expect(axios.request).not.toHaveBeenCalled();
  expect(context().sessionState).not.toBe('expired');
  expect(NativeModules.ServerTransport.clearCookies).not.toHaveBeenCalled();
  expect(clearOfflineContext).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
});

test('treats a refresh response without an access cookie as expired', async () => {
  axios.post.mockResolvedValueOnce({ headers: {} });
  const { tree, context } = await renderProvider();

  let error;
  await act(async () => {
    try {
      await context().makeRequest({ url: '/api/a', method: 'GET' });
    } catch (caught) {
      error = caught;
    }
  });

  expect(error).toBeInstanceOf(SessionExpiredError);
  expect(axios.request).not.toHaveBeenCalled();
  expect(context().sessionState).toBe('expired');
  await act(async () => tree.unmount());
});

test('does not apply a refresh from an old session generation', async () => {
  let resolveRefresh;
  axios.post.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveRefresh = resolve;
      })
  );
  const { tree, context } = await renderProvider();

  let error;
  const request = context().makeRequest({ url: '/api/a', method: 'GET' });
  mockGeneration = 2;
  await act(async () => {
    resolveRefresh(refreshResponse(validToken()));
    try {
      await request;
    } catch (caught) {
      error = caught;
    }
  });

  expect(error).toBeInstanceOf(Error);
  expect(error.message).toBe('Session changed');
  expect(context().accessToken).toBe(mockTokenValue);
  expect(axios.request).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
});

test('checkAuth renews the stored access token', async () => {
  const next = validToken();
  axios.post.mockResolvedValueOnce(refreshResponse(next));
  const { tree, context } = await renderProvider();

  let result;
  await act(async () => {
    result = await context().checkAuth();
  });

  expect(result).toBe(true);
  expect(context().sessionState).toBe('authenticated');
  expect(context().accessToken).toBe(next);
  expect(axios.post).toHaveBeenCalledWith(
    `${instance}/api/user/refresh_authentication`
  );
  await act(async () => tree.unmount());
});

test('checkAuth keeps the session usable offline without refreshing', async () => {
  NetInfo.fetch.mockResolvedValueOnce({
    isConnected: false,
    isInternetReachable: false,
  });
  const { tree, context } = await renderProvider();

  let result;
  await act(async () => {
    result = await context().checkAuth();
  });

  expect(result).toBe(true);
  expect(context().sessionState).toBe('authenticated');
  expect(axios.post).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
});
