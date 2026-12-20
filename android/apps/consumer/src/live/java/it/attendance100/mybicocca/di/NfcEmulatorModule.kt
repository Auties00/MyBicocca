package it.attendance100.mybicocca.di

import android.content.Context
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import it.attendance100.mybicocca.core.nfc.NfcTagEmulator
import it.attendance100.mybicocca.core.nfc.NfcUidEmulator
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object NfcEmulatorModule {

    @Provides
    @Singleton
    fun provideNfcTagEmulator(@ApplicationContext context: Context): NfcTagEmulator = NfcUidEmulator(context)
}
