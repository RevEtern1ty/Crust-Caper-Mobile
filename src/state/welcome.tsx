import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { useCheckout } from '../checkout/context';
import { useShop } from './shop';

const welcomeKey = 'crustcaper.welcome.v1';
type WelcomeMode = 'loading' | 'welcome' | 'menu';
const WelcomeContext = createContext<{ mode: WelcomeMode; enter: () => void } | null>(null);

export function WelcomeProvider({ children }: PropsWithChildren) {
  const { hydrated, count, draftStorageError } = useShop();
  const { journal, restoreFailed, guestSessionEndPending } = useCheckout();
  const [seen, setSeen] = useState<boolean | null>(null);
  const [openedForRecovery, setOpenedForRecovery] = useState(false);
  const hasSavedActivity = count > 0 || !!journal?.active || !!journal?.orderIds.length || guestSessionEndPending;
  const needsRecovery = !!draftStorageError || restoreFailed;

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(welcomeKey).then(
      saved => { if (active) setSeen(current => current === true || saved === '1'); },
      () => { if (active) setSeen(true); }, // A storage error must not block guest ordering.
    );
    return () => { active = false; };
  }, []);

  const enter = useCallback(() => {
    setSeen(true);
    void AsyncStorage.setItem(welcomeKey, '1').catch(() => undefined);
  }, []);

  useEffect(() => {
    // An existing cart or order opts a returning customer into the menu permanently.
    if (hasSavedActivity && seen !== true) enter();
  }, [enter, hasSavedActivity, seen]);

  useEffect(() => {
    if (needsRecovery) setOpenedForRecovery(true);
  }, [needsRecovery]);

  let mode: WelcomeMode = 'welcome';
  if (seen || hasSavedActivity || needsRecovery || openedForRecovery) mode = 'menu';
  else if (seen === null || !hydrated || !journal) mode = 'loading';

  return <WelcomeContext.Provider value={{ mode, enter }}>{children}</WelcomeContext.Provider>;
}

export function useWelcome() {
  const value = useContext(WelcomeContext);
  if (!value) throw new Error('useWelcome requires WelcomeProvider');
  return value;
}
