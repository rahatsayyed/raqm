import { Platform } from 'react-native';
import { refreshWidgets as nativeRefresh } from '../../modules/sms-reader/src/SmsReaderModule';

export function refreshWidgets(): void {
  if (Platform.OS === 'android') nativeRefresh().catch(() => {});
}
