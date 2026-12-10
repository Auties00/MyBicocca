package it.attendance100.mybicocca.di

import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import it.attendance100.mybicocca.core.nfc.NfcTagEmulator
import it.attendance100.mybicocca.demo.DemoNfcTagEmulator
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object NfcEmulatorModule {

    @Provides
    @Singleton
    fun provideNfcTagEmulator(): NfcTagEmulator = DemoNfcTagEmulator()
}
