import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { useCheckout } from '../checkout/context';
import { useShop } from './shop';

const welcomeKey = 'crustcaper.welcome.v1';
type WelcomeMode = 'loading' | 'welcome' | 'menu';
const WelcomeContext = createContext<{ mode: WelcomeMode; enter: () => void } | null>(null);

export function WelcomeProvider({ children }: PropsWithChildren) {
  const { hydrated, count, draftStorageError } = useShop();
  const { journal, restoring, restoreFailed } = useCheckout();
  const [seen, setSeen] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(welcomeKey).then(
      saved => { if (active) setSeen(current => current === true || saved === '1'); },
      () => { if (active) setSeen(true); }, // A storage error must not block guest ordering.
    );
    return () => { active = false; };
  }, []);

  function enter() {
    setSeen(true);
    void AsyncStorage.setItem(welcomeKey, '1').catch(() => undefined);
  }

  let mode: WelcomeMode = 'welcome';
  if (seen || count > 0 || journal?.active || draftStorageError || restoreFailed) mode = 'menu';
  else if (seen === null || !hydrated || restoring) mode = 'loading';

  return <WelcomeContext.Provider value={{ mode, enter }}>{children}</WelcomeContext.Provider>;
}

export function useWelcome() {
  const value = useContext(WelcomeContext);
  if (!value) throw new Error('useWelcome requires WelcomeProvider');
  return value;
}
