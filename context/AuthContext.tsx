import { createContext, useEffect, useRef, useState } from 'react';
import { useStorageState } from './useStorageState';
import { User } from '@/types/user';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { canReachNetwork, resolveNetworkState, type NetworkState } from '@/utils/network';
import axios from 'axios';
import ReactNativeBlobUtil from 'react-native-blob-util';

import { LogInResponse, RequestParams } from '@/types/auth';
import { ProductType, ProductTypeWithCompanyId } from '@/types/farmer';
import { CompanyInfo } from '@/types/company';
import { Country } from '@/types/country';
import uuid from 'react-native-uuid';
import { Plot } from '@/types/plot';
import { decode } from 'base-64';
import realm from '@/realm/useRealm';
import { FarmerSchema } from '@/realm/schemas';

import guestCountries from '@/context/guestCountries.json';
import guestProductTypes from '@/context/guestProductTypes.json';
import { useSelectedFarmerState } from '@/state/state';
import { NativeModules, AppState } from 'react-native';
import { getItemAsync } from 'expo-secure-store';
import { clearOfflineContext, currentOfflinePath, selectOfflineContext } from '@/realm/context';
import { allowSessionRequests, cancelSessionRequests, isCurrentSession, sessionGeneration } from '@/utils/sessionRequests';
import { accessTokenFromSetCookie, SessionExpiredError } from '@/utils/session';
import { syncFarmerCache } from '@/utils/farmerSync';

const imageDirectoryJobs = new Map<string, Promise<void>>();


export type SessionState =
  | 'unknown'
  | 'authenticated'
  | 'guest'
  | 'expired'
  | 'none';

type RefreshResult =
  | { status: 'refreshed'; token: string }
  | { status: 'expired' }
  | { status: 'error'; error: unknown }
  | { status: 'changed' };

export const AuthContext = createContext<{
  logIn: (username: string, password: string) => Promise<LogInResponse>;
  logOut: () => Promise<void>;
  logInGuest: () => Promise<void>;
  checkAuth: () => Promise<boolean>;
  selectCompany: (company: number | string | null) => void;
  setNewPlot: (plot: Plot) => void;
  setInstance: (instance: string) => void;
  setDocumentationModal: (value: boolean) => void;
  refreshFarmers: (user: User) => Promise<void>;
  instance: string;
  makeRequest: ({ url, method, body, headers }: RequestParams) => Promise<any>;
  accessToken: string | null;
  sessionState: SessionState;
  user: User | null;
  selectedCompany: number | string | null;
  companies: (CompanyInfo | undefined)[] | string | null;
  productTypes: ProductTypeWithCompanyId[] | ProductType[] | string | null;
  countries: Country[] | string | null;
  guestAccess: boolean;
  isConnected: boolean;
  networkState: NetworkState;
  newPlot: Plot | null;
  documentationModal: boolean;
}>({
  logIn: async () => ({ success: false, errorStatus: '' }),
  logOut: async () => undefined,
  logInGuest: async () => void 0,
  checkAuth: async () => false,
  makeRequest: async () => null,
  selectCompany: () => null,
  setNewPlot: () => null,
  setInstance: () => null,
  setDocumentationModal: () => null,
  refreshFarmers: async () => void 0,
  instance: process.env.EXPO_PUBLIC_API_URI ?? '',
  accessToken: null,
  sessionState: 'unknown',
  user: null,
  companies: null,
  selectedCompany: null,
  productTypes: null,
  countries: null,
  guestAccess: false,
  isConnected: false,
  networkState: 'unknown',
  newPlot: null,
  documentationModal: false,
});

export const isTokenExpired = (token: string): boolean => {
  // The local backend can issue an opaque token instead of a JWT. There is
  // no expiry to inspect in that case, so leave the session untouched instead
  // of surfacing a decoding error in LogBox.
  if (!token || token.split('.').length !== 3) {
    return false;
  }

  try {
    const payload = JSON.parse(decode(token.split('.')[1]));
    const expirationDate = new Date(payload.exp * 1000);
    const currentDate = new Date();

    return expirationDate < currentDate;
  } catch {
    return false;
  }
};

export function SessionProvider(props: React.PropsWithChildren<any>) {
  const [accessToken, setAccessToken] = useStorageState<string | null>(
    'access_token',
    null
  );
  const [user, setUser] = useStorageState<User | null>('user', null);
  const [selectedCompany, setSelectedCompany] = useStorageState<
    number | string | null
  >('selected_company', null, 'asyncStorage');
  const [companies, setCompanies] = useStorageState<
    (CompanyInfo | undefined)[] | string | null
  >('companies', null, 'asyncStorage');
  const [productTypes, setProductTypes] = useStorageState<
    ProductTypeWithCompanyId[] | ProductType[] | string | null
  >('product_type', null, 'asyncStorage');
  const [countries, setCountries] = useStorageState<Country[] | string | null>(
    'countries',
    null,
    'asyncStorage'
  );

  const [instance, setStoredInstance] = useStorageState<string>(
    'instance',
    process.env.EXPO_PUBLIC_API_URI ?? ''
  );

  const { setSelectedFarmer } = useSelectedFarmerState();

  const [documentationModal, setDocumentationModal] = useState<boolean>(false);

  const [guestAccess, setGuestAccess] = useState<boolean>(false);
  const [sessionState, setSessionState] = useState<SessionState>('unknown');

  useEffect(() => {
    if (guestAccess) {
      setSessionState('guest');
      return;
    }

    if (!accessToken || accessToken === 'none') {
      setSessionState('none');
    }
  }, [accessToken, guestAccess]);

  const setInstance = (value: string) => {
    // The login screen must be able to switch servers before authentication.
    // Only an authenticated session is pinned to its current server.
    if (accessToken && accessToken !== 'none') return;
    void setStoredInstance(value);
  };

  useEffect(() => {
    if (instance === 'none') void setStoredInstance(process.env.EXPO_PUBLIC_API_URI ?? '');
  }, [instance]);

  // Guest defaults must not be written to storage for authenticated sessions.
  // They were racing with the values fetched during login and overwriting them
  // on the next app start. logInGuest sets both lists explicitly.

  const [networkState, setNetworkState] = useState<NetworkState>('unknown');
  const isConnected = networkState === 'online';
  const [newPlot, setNewPlot] = useState<Plot | null>(null);
  const renderGeneration = sessionGeneration();
  const tokenRef = useRef<string | null>(accessToken);
  const refreshRef = useRef<{
    key: string;
    promise: Promise<RefreshResult>;
  } | null>(null);
  const sessionExpiredRef = useRef(false);

  useEffect(() => {
    tokenRef.current = accessToken;
  }, [accessToken]);

  /**
   * Renews the access token once for every concurrent caller. It never clears
   * cookies or the offline Realm: an expired refresh token is a reason to ask
   * for credentials, not to discard the pending queue.
   */
  const refreshSession = async (generation: number): Promise<RefreshResult> => {
    const key = `${instance}|${generation}`;
    const pending = refreshRef.current;
    if (pending?.key === key) return pending.promise;

    const promise = (async (): Promise<RefreshResult> => {
      const startingToken = tokenRef.current;
      try {
        const response = await axios.post(
          `${instance}/api/user/refresh_authentication`
        );
        const refreshedToken = accessTokenFromSetCookie(
          response.headers['set-cookie']
        );

        // A login or another refresh may have replaced the session while this
        // request was in flight. Do not let the old response clobber it.
        if (
          !isCurrentSession(generation) ||
          tokenRef.current !== startingToken
        ) {
          return { status: 'changed' };
        }
        if (!refreshedToken) {
          sessionExpiredRef.current = true;
          setSessionState('expired');
          return { status: 'expired' };
        }

        tokenRef.current = refreshedToken;
        sessionExpiredRef.current = false;
        await setAccessToken(refreshedToken);
        setSessionState('authenticated');
        return { status: 'refreshed', token: refreshedToken };
      } catch (error) {
        if (
          !isCurrentSession(generation) ||
          tokenRef.current !== startingToken
        ) {
          return { status: 'changed' };
        }
        const status = (error as { response?: { status?: number } })?.response
          ?.status;
        if (status === 401) {
          sessionExpiredRef.current = true;
          setSessionState('expired');
          return { status: 'expired' };
        }
        return { status: 'error', error };
      }
    })();

    refreshRef.current = { key, promise };
    promise.finally(() => {
      if (refreshRef.current?.promise === promise) refreshRef.current = null;
    });
    return promise;
  };

  // Reads NetInfo on demand and keeps the shared state in sync, so the session
  // check and the foreground refresh agree on what "online" means.
  const readNetworkState = async (): Promise<NetworkState> => {
    const state = resolveNetworkState(await NetInfo.fetch());
    setNetworkState(state);
    return state;
  };

  const checkAuth = async (): Promise<boolean> => {
    const connected = canReachNetwork(await readNetworkState());
    // A cached authenticated session must remain usable offline, but the
    // Realm context is held in memory and has to be restored after a cold
    // start too. Always prefer the persisted account/server: the state hooks
    // initially contain the build-time API URI and only hydrate later, which
    // would otherwise select a different offline Realm for the same account.
    let account: User | null = null;
    const storedUser = await getItemAsync('user');
    if (storedUser) account = JSON.parse(storedUser);

    let server = '';
    const storedInstance = await getItemAsync('instance');
    if (storedInstance) {
      server = JSON.parse(storedInstance);
    } else if (instance && instance !== 'none') {
      server = instance;
    }

    if (!account && user && typeof user === 'object') {
      account = user;
    }
    if (!server && instance && instance !== 'none') {
      server = instance;
    }
    if (account?.id != null && server) {
      await selectOfflineContext(server, account.id);
      allowSessionRequests(server);
    } else if (accessToken && accessToken !== 'none') {
      setSessionState('expired');
      return false;
    }
    if (!connected) {
      sessionExpiredRef.current = false;
      setSessionState('authenticated');
      return true;
    }

    if (accessToken && !isTokenExpired(accessToken)) {
      sessionExpiredRef.current = false;
      setSessionState('authenticated');
      return true;
    }

    // The stored access token expired: try to renew it before giving up, so a
    // valid refresh token keeps the session without asking for credentials.
    if (accessToken && accessToken !== 'none') {
      const result = await refreshSession(sessionGeneration());
      if (result.status === 'refreshed') return true;
      if (result.status === 'changed') return false;
      if (result.status === 'error') {
        console.error('Error refreshing the session:', result.error);
      }
    }

    setSessionState(accessToken && accessToken !== 'none' ? 'expired' : 'none');
    return false;
  };

  const logIn = async (
    username: string,
    password: string
  ): Promise<LogInResponse> => {
    if (!NativeModules.ServerTransport) return { success: false, errorStatus: 'GENERIC_ERROR' };
    const generation = sessionGeneration();
    try {
      allowSessionRequests(instance);
      const responseLogin = await axios.post(`${instance}/api/user/login`, {
        username,
        password,
      });

      const accessToken = accessTokenFromSetCookie(
        responseLogin.headers['set-cookie']
      );

      if (accessToken) {
        const responseUserData = await axios.get(
          `${instance}/api/user/profile`
        );

        if (responseUserData.data.status === 'OK') {
          if (!isCurrentSession(generation)) return { success: false, errorStatus: 'GENERIC_ERROR' };
          setGuestAccess(false);
          setSessionState('authenticated');
          const user = responseUserData.data.data as User;
          await selectOfflineContext(instance, user.id);
          await setUser(user);
          await setSelectedCompany(user.companyIds[0]);

          await fetchProductTypes(user);
          await fetchCountries();
          // The farmer cache is a convenience for offline use; a failed sync
          // must not fail the login that already succeeded.
          await fetchFarmers(user).catch(() => undefined);

          const companyDetailsPromises = user.companyIds.map((companyId) =>
            axios.get(`${instance}/api/company/profile/${companyId}`)
          );

          const companyDetailsResponses = await Promise.all(
            companyDetailsPromises
          );

          const companyDetails = companyDetailsResponses.map(
            async (response) => {
              if (response.data.status === 'OK' && response.data.data.logo) {
                const logoFilePath = await downloadImageToFileSystem(
                  `${instance}/api/common/image/${response.data.data.logo.storageKey}/SMALL`,
                  accessToken,
                  currentOfflinePath()
                );

                const companyInfo = {
                  id: response.data.data.id,
                  name: response.data.data.name,
                  logo: logoFilePath,
                } as CompanyInfo;
                return companyInfo;
              } else if (response.data.status === 'OK') {
                const companyInfo = {
                  id: response.data.data.id,
                  name: response.data.data.name,
                  logo: null,
                } as CompanyInfo;
                return companyInfo;
              }
            }
          );
          const companyDetailsResp = await Promise.all(companyDetails);

          if (!isCurrentSession(generation)) return { success: false, errorStatus: 'GENERIC_ERROR' };
          await setCompanies(companyDetailsResp);
          tokenRef.current = accessToken;
          sessionExpiredRef.current = false;
          await setAccessToken(accessToken);

          return { success: true, errorStatus: '' };
        }
        throw new Error('Invalid user profile');
      }
      throw new Error('Missing authentication cookie');
    } catch (error: any) {
      if (isCurrentSession(generation)) {
        try {
          await cancelSessionRequests();
          await NativeModules.ServerTransport.clearCookies();
          tokenRef.current = null;
          sessionExpiredRef.current = false;
          await setAccessToken(null);
          setSessionState('none');
          await setUser(null);
          await setSelectedCompany(null);
          await setCompanies(null);
          clearOfflineContext();
        } catch (_) {
          // Keep requests blocked if session cleanup fails.
        }
      }
      if (error?.response?.data?.status === 'AUTH_ERROR') {
        return { success: false, errorStatus: 'AUTH_ERROR' };
      } else {
        return { success: false, errorStatus: 'GENERIC_ERROR' };
      }
    }

    return { success: false, errorStatus: 'GENERIC_ERROR' };
  };

  const logOut = async () => {
    if (!NativeModules.ServerTransport) throw new Error('Server transport is unavailable');
    await cancelSessionRequests();
    await NativeModules.ServerTransport.clearCookies();
    tokenRef.current = null;
    sessionExpiredRef.current = false;
    await setAccessToken(null);
    setSessionState('none');
    await setUser(null);
    await setSelectedCompany(null);
    await setCompanies(null);
    await setProductTypes(null);
    await setCountries(null);
    setSelectedFarmer(null);
    setNewPlot(null);
    setGuestAccess(false);

    clearOfflineContext();
  };

  const logInGuest = async () => {
    allowSessionRequests(instance);
    tokenRef.current = null;
    sessionExpiredRef.current = false;
    await selectOfflineContext(instance, 0);
    setGuestAccess(true);
    setSessionState('guest');
    await setUser(null);
    await setSelectedCompany(null);
    await setCompanies(null);
    setSelectedFarmer(null);
    await setCountries(guestCountries as Country[]);
    await setProductTypes(guestProductTypes as any);

    const defaultFarmer = (await realm.realmRead(
      FarmerSchema,
      undefined,
      undefined,
      undefined,
      undefined,
      'id == "0"'
    )) as any;

    if (defaultFarmer.length === 0) {
      const farmerBody = {
        id: 0,
        companyId: 0,
        farmerCompanyInternalId: '0',
        type: 'FARMER',
        name: 'Guest',
        surname: 'Farmer',
        phone: '',
        email: '',
        hasSmartphone: false,
        gender: 'N_A',
        location: {
          address: {
            cell: '',
            sector: '',
            village: '',
            address: 'Address 123',
            city: 'City',
            state: 'State',
            zip: '1000',
            hondurasFarm: '',
            hondurasVillage: '',
            hondurasMunicipality: '',
            hondurasDepartment: '',
            country: {
              id: 83,
              code: 'DE',
              name: 'Germany',
            },
            otherAddress: '',
          },
        },
        bank: {
          accountHolderName: '',
          accountNumber: '',
          bankName: '',
          additionalInformation: '',
        },
        farm: {
          areaUnit: 'ha',
          totalCultivatedArea: 10,
          farmPlantInformationList: [],
          organic: false,
          areaOrganicCertified: 0,
          startTransitionToOrganic: '',
        },
        associations: [],
        cooperatives: [],
        certifications: [],
        productTypes: [],
        plots: [],
      };

      const farmerRealm = {
        id: '0',
        userId: '0',
        companyId: '0',
        data: JSON.stringify(farmerBody),
        name: 'Guest',
        surname: 'Farmer',
        synced: false,
      };

      await realm.realmWrite(FarmerSchema, farmerRealm);

      setSelectedFarmer(farmerBody);
    } else {
      setSelectedFarmer(JSON.parse(defaultFarmer[0].data));
    }
  };

  const makeRequest = async ({ url, method, body, headers, timeout }: RequestParams) => {
    const generation = renderGeneration;
    if (!isCurrentSession(generation)) throw new Error('Session changed');
    if (sessionExpiredRef.current) throw new SessionExpiredError();

    const send = () =>
      axios.request({
        url: instance + url,
        method,
        headers: {
          'Cache-Control': 'no-cache, no-store, max-age=0, must-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
          ...headers,
        },
        data: body,
        timeout,
      });

    const token = tokenRef.current ?? accessToken ?? '';
    let refreshed = false;
    if (isTokenExpired(token)) {
      const result = await refreshSession(generation);
      if (result.status === 'changed') throw new Error('Session changed');
      if (result.status === 'expired') throw new SessionExpiredError();
      if (result.status === 'error') throw result.error;
      refreshed = true;
    }

    try {
      const response = await send();
      if (!isCurrentSession(generation)) throw new Error('Session changed');
      return response;
    } catch (error) {
      if (!isCurrentSession(generation)) throw new Error('Session changed');
      // A 401 is returned by the security filter before the controller, so the
      // request had no side effect and can be retried once after renewing.
      const status = (error as { response?: { status?: number } })?.response
        ?.status;
      if (!refreshed && status === 401) {
        const result = await refreshSession(generation);
        if (result.status === 'changed') throw new Error('Session changed');
        if (result.status === 'expired') throw new SessionExpiredError();
        if (result.status === 'error') throw result.error;
        const retry = await send();
        if (!isCurrentSession(generation)) throw new Error('Session changed');
        return retry;
      }
      throw error;
    }
  };

  const fetchProductTypes = async (user: User) => {
    const generation = sessionGeneration();
    const productTypesPromises = user.companyIds.map((companyId) =>
      axios
        .get(
          `${instance}/api/company/${companyId}/product-types?limit=1000&offset=0`
        )
        .then((response) => ({ response, companyId }))
    );

    const productTypesResponses = await Promise.all(productTypesPromises);

    const productTypes = productTypesResponses.map(
      async ({ response, companyId }) => {
        if (response.data.status === 'OK') {
          return { companyId, productTypes: response.data.data.items };
        }
      }
    );

    const productTypesResp = await Promise.all(productTypes);

    if (isCurrentSession(generation)) await setProductTypes(productTypesResp as any);
  };

  const fetchCountries = async () => {
    const generation = sessionGeneration();
    const countriesResponse = await axios.get(
      `${instance}/api/common/countries?requestType=FETCH&limit=500&sort=ASC`
    );
    const countriesResp = countriesResponse.data.data.items as Country[];
    if (isCurrentSession(generation)) await setCountries(countriesResp);
  };

  const fetchFarmers = async (user: User) => {
    const generation = sessionGeneration();
    const path = currentOfflinePath();

    // Fetch every company before touching the Realm: a failed request must
    // leave the cache that the list shows untouched.
    await syncFarmerCache({
      userId: user.id,
      companyIds: user.companyIds,
      instance,
      request: (url) => axios.get(url),
      replace: async (records) => {
        if (isCurrentSession(generation) && currentOfflinePath() === path) {
          await realm.realmReplaceAll(FarmerSchema, 'synced == true', records);
        }
      },
    });
  };

  useEffect(() => {
    // NetInfo can stay with the state from before the app went to the
    // background; recheck when the user comes back so the list decides
    // between the API and the cache with fresh information.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void readNetworkState();
    });
    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setNetworkState(resolveNetworkState(state));
    });
    return () => {
      unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        logIn,
        logOut,
        logInGuest,
        guestAccess,
        checkAuth,
        selectCompany: setSelectedCompany,
        makeRequest,
        accessToken,
        sessionState,
        user,
        selectedCompany,
        companies,
        productTypes,
        countries,
        isConnected,
        networkState,
        newPlot,
        setNewPlot,
        instance,
        setInstance,
        setDocumentationModal,
        documentationModal,
        refreshFarmers: fetchFarmers,
      }}
    >
      {props.children}
    </AuthContext.Provider>
  );
}

const downloadImageToFileSystem = async (url: string, accessToken: string, contextPath: string) => {
  try {
    const { config, fs } = ReactNativeBlobUtil;
    const imageCacheDir = `${fs.dirs.CacheDir}/inatrace_images_${contextPath}`;
    let job = imageDirectoryJobs.get(imageCacheDir);
    if (!job) {
      job = (async () => { if (!await fs.exists(imageCacheDir)) await fs.mkdir(imageCacheDir); })();
      imageDirectoryJobs.set(imageCacheDir, job);
      job.finally(() => imageDirectoryJobs.delete(imageCacheDir)).catch(() => undefined);
    }
    await job;

    const options = {
      path: `${imageCacheDir}/${uuid.v4()}.png`,
      HTTPHeader: {
        Cookie: accessToken,
      },
    };

    const res = await config(options).fetch('GET', url);
    const filePath = res.path();
    return 'file://' + filePath;
  } catch (error) {
    console.error('Error downloading and saving image:', error);
    return null;
  }
};
