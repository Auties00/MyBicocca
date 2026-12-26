package it.attendance100.mybicocca.di

import it.attendance100.mybicocca.data.repository.CoffeecAppRepositoryImpl
import it.attendance100.mybicocca.data.repository.MensaPickupPointRepositoryImpl
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import it.attendance100.mybicocca.data.local.mensa.BundledMensaEligibilityProvider
import it.attendance100.mybicocca.data.repository.AccountRepositoryImpl
import it.attendance100.mybicocca.data.repository.AppLockRepositoryImpl
import it.attendance100.mybicocca.data.repository.AppearanceSettingsRepositoryImpl
import it.attendance100.mybicocca.data.repository.AppointmentRepositoryImpl
import it.attendance100.mybicocca.data.repository.AttendanceRepositoryImpl
import it.attendance100.mybicocca.data.calendar.IcsCalendarExporter
import it.attendance100.mybicocca.data.repository.CalendarRepositoryImpl
import it.attendance100.mybicocca.data.repository.ExternalCalendarRepositoryImpl
import it.attendance100.mybicocca.data.repository.ConnectivityRepositoryImpl
import it.attendance100.mybicocca.data.repository.CareerCourseRepositoryImpl
import it.attendance100.mybicocca.data.repository.CourseSelectionRepositoryImpl
import it.attendance100.mybicocca.data.repository.CareerInViewRepositoryImpl
import it.attendance100.mybicocca.data.repository.DeepLinkRepositoryImpl
import it.attendance100.mybicocca.data.repository.DocumentRepositoryImpl
import it.attendance100.mybicocca.data.repository.ElearningAssignmentRepositoryImpl
import it.attendance100.mybicocca.data.repository.ElearningBadgeRepositoryImpl
import it.attendance100.mybicocca.data.repository.ElearningCatalogRepositoryImpl
import it.attendance100.mybicocca.data.repository.ElearningCourseRepositoryImpl
import it.attendance100.mybicocca.data.repository.ElearningFileRepositoryImpl
import it.attendance100.mybicocca.data.repository.ElearningForumRepositoryImpl
import it.attendance100.mybicocca.data.repository.ElearningGradeRepositoryImpl
import it.attendance100.mybicocca.data.repository.ElearningQuizRepositoryImpl
import it.attendance100.mybicocca.data.repository.EnrollmentRepositoryImpl
import it.attendance100.mybicocca.data.repository.ExamRepositoryImpl
import it.attendance100.mybicocca.data.repository.FileOpenPreferenceRepositoryImpl
import it.attendance100.mybicocca.data.repository.HapticSettingsRepositoryImpl
import it.attendance100.mybicocca.data.library.WorkManagerLibraryCrowdingSyncScheduler
import it.attendance100.mybicocca.data.location.DeviceLocationProvider
import it.attendance100.mybicocca.data.repository.LibraryCrowdingHistoryRepositoryImpl
import it.attendance100.mybicocca.data.repository.LibraryRepositoryImpl
import it.attendance100.mybicocca.data.repository.MapRepositoryImpl
import it.attendance100.mybicocca.data.repository.MensaAllergenPreferencesRepositoryImpl
import it.attendance100.mybicocca.data.repository.MensaRepositoryImpl
import it.attendance100.mybicocca.data.repository.NotificationSettingsRepositoryImpl
import it.attendance100.mybicocca.data.repository.PdfViewerSettingsRepositoryImpl
import it.attendance100.mybicocca.data.repository.PrivacySettingsRepositoryImpl
import it.attendance100.mybicocca.data.repository.QuestionnaireRepositoryImpl
import it.attendance100.mybicocca.data.repository.SearchHistoryRepositoryImpl
import it.attendance100.mybicocca.data.repository.SecuritySettingsRepositoryImpl
import it.attendance100.mybicocca.data.repository.StudyPlanRepositoryImpl
import it.attendance100.mybicocca.data.repository.TaxRepositoryImpl
import it.attendance100.mybicocca.data.repository.TranscriptRepositoryImpl
import it.attendance100.mybicocca.data.repository.UpdateRepositoryImpl
import it.attendance100.mybicocca.data.repository.ProgrammeOfferRepositoryImpl
import it.attendance100.mybicocca.data.repository.VideoPlaybackRepositoryImpl
import it.attendance100.mybicocca.domain.repository.AccountRepository
import it.attendance100.mybicocca.domain.repository.AppLockRepository
import it.attendance100.mybicocca.domain.repository.AppearanceSettingsRepository
import it.attendance100.mybicocca.domain.repository.AppointmentRepository
import it.attendance100.mybicocca.domain.repository.AttendanceRepository
import it.attendance100.mybicocca.domain.repository.CalendarExporter
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import it.attendance100.mybicocca.domain.repository.ConnectivityRepository
import it.attendance100.mybicocca.domain.repository.CareerCourseRepository
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import it.attendance100.mybicocca.domain.repository.CareerInViewRepository
import it.attendance100.mybicocca.domain.repository.DeepLinkRepository
import it.attendance100.mybicocca.domain.repository.DocumentRepository
import it.attendance100.mybicocca.domain.repository.ElearningAssignmentRepository
import it.attendance100.mybicocca.domain.repository.ElearningBadgeRepository
import it.attendance100.mybicocca.domain.repository.ElearningCatalogRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import it.attendance100.mybicocca.domain.repository.ElearningFileRepository
import it.attendance100.mybicocca.domain.repository.ElearningForumRepository
import it.attendance100.mybicocca.domain.repository.ElearningGradeRepository
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import it.attendance100.mybicocca.domain.repository.EnrollmentRepository
import it.attendance100.mybicocca.domain.repository.ExamRepository
import it.attendance100.mybicocca.domain.repository.FileOpenPreferenceRepository
import it.attendance100.mybicocca.domain.repository.HapticSettingsRepository
import it.attendance100.mybicocca.domain.repository.LastKnownLocationSource
import it.attendance100.mybicocca.domain.repository.LibraryCrowdingHistoryRepository
import it.attendance100.mybicocca.domain.repository.LibraryCrowdingSyncScheduler
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.domain.repository.MapRepository
import it.attendance100.mybicocca.data.repository.MensaFavouritesRepositoryImpl
import it.attendance100.mybicocca.domain.repository.MensaAllergenPreferencesRepository
import it.attendance100.mybicocca.domain.repository.MensaFavouritesRepository
import it.attendance100.mybicocca.domain.repository.MensaPickupPointRepository
import it.attendance100.mybicocca.domain.repository.MensaEligibilityProvider
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.domain.repository.MensaSignUpRepository
import it.attendance100.mybicocca.data.repository.MensaSignUpRepositoryImpl
import it.attendance100.mybicocca.data.repository.SavedDataRepositoryImpl
import it.attendance100.mybicocca.domain.repository.NotificationSettingsRepository
import it.attendance100.mybicocca.domain.repository.PdfViewerSettingsRepository
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import it.attendance100.mybicocca.domain.repository.QuestionnaireRepository
import it.attendance100.mybicocca.domain.repository.SearchHistoryRepository
import it.attendance100.mybicocca.domain.repository.SecuritySettingsRepository
import it.attendance100.mybicocca.domain.repository.StudyPlanRepository
import it.attendance100.mybicocca.domain.repository.TaxRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import it.attendance100.mybicocca.domain.repository.UpdateRepository
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.repository.SavedDataRepository
import it.attendance100.mybicocca.domain.repository.VideoPlaybackRepository
import javax.inject.Singleton

/**
 * Binds the domain repository interfaces to their data-layer implementations, all singletons so
 * each repository's in-memory state (mutexes, caches, callbacks) is process-wide.
 */
@Suppress("unused")
@Module
@InstallIn(SingletonComponent::class)
abstract class RepositoryModule {

    @Binds
    @Singleton
    abstract fun bindAdminMessageRepository(impl: it.attendance100.mybicocca.data.admin.AdminMessageRepositoryImpl): it.attendance100.mybicocca.domain.repository.admin.AdminMessageRepository

    @Binds
    @Singleton
    abstract fun bindAccountRepository(impl: AccountRepositoryImpl): AccountRepository

    @Binds
    @Singleton
    abstract fun bindAppLockRepository(impl: AppLockRepositoryImpl): AppLockRepository

    @Binds
    @Singleton
    abstract fun bindCalendarRepository(impl: CalendarRepositoryImpl): CalendarRepository

    @Binds
    @Singleton
    abstract fun bindCoffeecAppRepository(impl: CoffeecAppRepositoryImpl): CoffeecAppRepository

    @Binds
    @Singleton
    abstract fun bindExternalCalendarRepository(impl: ExternalCalendarRepositoryImpl): ExternalCalendarRepository

    @Binds
    @Singleton
    abstract fun bindProgrammeOfferRepository(impl: ProgrammeOfferRepositoryImpl): ProgrammeOfferRepository

    @Binds
    abstract fun bindCalendarExporter(impl: IcsCalendarExporter): CalendarExporter
    @Binds
    @Singleton
    abstract fun bindConnectivityRepository(impl: ConnectivityRepositoryImpl): ConnectivityRepository

    @Binds
    @Singleton
    abstract fun bindStudyPlanRepository(impl: StudyPlanRepositoryImpl): StudyPlanRepository

    @Binds
    @Singleton
    abstract fun bindCourseSelectionRepository(impl: CourseSelectionRepositoryImpl): CourseSelectionRepository

    @Binds
    @Singleton
    abstract fun bindCareerCourseRepository(impl: CareerCourseRepositoryImpl): CareerCourseRepository

    @Binds
    @Singleton
    abstract fun bindTranscriptRepository(impl: TranscriptRepositoryImpl): TranscriptRepository

    @Binds
    @Singleton
    abstract fun bindAttendanceRepository(impl: AttendanceRepositoryImpl): AttendanceRepository

    @Binds
    @Singleton
    abstract fun bindElearningCourseRepository(impl: ElearningCourseRepositoryImpl): ElearningCourseRepository

    @Binds
    @Singleton
    abstract fun bindElearningCatalogRepository(impl: ElearningCatalogRepositoryImpl): ElearningCatalogRepository

    @Binds
    @Singleton
    abstract fun bindElearningAssignmentRepository(impl: ElearningAssignmentRepositoryImpl): ElearningAssignmentRepository

    @Binds
    @Singleton
    abstract fun bindElearningQuizRepository(impl: ElearningQuizRepositoryImpl): ElearningQuizRepository

    @Binds
    @Singleton
    abstract fun bindElearningForumRepository(impl: ElearningForumRepositoryImpl): ElearningForumRepository

    @Binds
    @Singleton
    abstract fun bindElearningFileRepository(impl: ElearningFileRepositoryImpl): ElearningFileRepository

    @Binds
    @Singleton
    abstract fun bindElearningGradeRepository(impl: ElearningGradeRepositoryImpl): ElearningGradeRepository

    @Binds
    @Singleton
    abstract fun bindElearningBadgeRepository(impl: ElearningBadgeRepositoryImpl): ElearningBadgeRepository

    @Binds
    @Singleton
    abstract fun bindVideoPlaybackRepository(impl: VideoPlaybackRepositoryImpl): VideoPlaybackRepository

    @Binds
    @Singleton
    abstract fun bindExamRepository(impl: ExamRepositoryImpl): ExamRepository

    @Binds
    @Singleton
    abstract fun bindTaxRepository(impl: TaxRepositoryImpl): TaxRepository

    @Binds
    @Singleton
    abstract fun bindQuestionnaireRepository(impl: QuestionnaireRepositoryImpl): QuestionnaireRepository

    @Binds
    @Singleton
    abstract fun bindMapRepository(impl: MapRepositoryImpl): MapRepository

    @Binds
    @Singleton
    abstract fun bindSearchHistoryRepository(impl: SearchHistoryRepositoryImpl): SearchHistoryRepository

    @Binds
    @Singleton
    abstract fun bindEnrollmentRepository(impl: EnrollmentRepositoryImpl): EnrollmentRepository

    @Binds
    @Singleton
    abstract fun bindAppointmentRepository(impl: AppointmentRepositoryImpl): AppointmentRepository

    @Binds
    @Singleton
    abstract fun bindLibraryRepository(impl: LibraryRepositoryImpl): LibraryRepository

    @Binds
    @Singleton
    abstract fun bindSavedDataRepository(impl: SavedDataRepositoryImpl): SavedDataRepository

    @Binds
    @Singleton
    abstract fun bindLibraryCrowdingHistoryRepository(
        impl: LibraryCrowdingHistoryRepositoryImpl,
    ): LibraryCrowdingHistoryRepository

    @Binds
    @Singleton
    abstract fun bindLibraryCrowdingSyncScheduler(
        impl: WorkManagerLibraryCrowdingSyncScheduler,
    ): LibraryCrowdingSyncScheduler

    @Binds
    @Singleton
    abstract fun bindLastKnownLocationSource(
        impl: DeviceLocationProvider,
    ): LastKnownLocationSource

    @Binds
    @Singleton
    abstract fun bindMensaAllergenPreferencesRepository(impl: MensaAllergenPreferencesRepositoryImpl): MensaAllergenPreferencesRepository

    @Binds
    @Singleton
    abstract fun bindMensaFavouritesRepository(impl: MensaFavouritesRepositoryImpl): MensaFavouritesRepository

    @Binds
    @Singleton
    abstract fun bindMensaPickupPointRepository(impl: MensaPickupPointRepositoryImpl): MensaPickupPointRepository

    @Binds
    @Singleton
    abstract fun bindMensaEligibilityProvider(impl: BundledMensaEligibilityProvider): MensaEligibilityProvider

    // One per sign-up: each instance holds that sign-up's session.
    @Binds
    abstract fun bindMensaSignUpRepository(impl: MensaSignUpRepositoryImpl): MensaSignUpRepository

    @Binds
    @Singleton
    abstract fun bindMensaRepository(impl: MensaRepositoryImpl): MensaRepository

    @Binds
    @Singleton
    abstract fun bindAppearanceSettingsRepository(impl: AppearanceSettingsRepositoryImpl): AppearanceSettingsRepository

    @Binds
    @Singleton
    abstract fun bindSecuritySettingsRepository(impl: SecuritySettingsRepositoryImpl): SecuritySettingsRepository

    @Binds
    @Singleton
    abstract fun bindPrivacySettingsRepository(impl: PrivacySettingsRepositoryImpl): PrivacySettingsRepository

    @Binds
    @Singleton
    abstract fun bindHapticSettingsRepository(impl: HapticSettingsRepositoryImpl): HapticSettingsRepository

    @Binds
    @Singleton
    abstract fun bindNotificationSettingsRepository(impl: NotificationSettingsRepositoryImpl): NotificationSettingsRepository

    @Binds
    @Singleton
    abstract fun bindFileOpenPreferenceRepository(impl: FileOpenPreferenceRepositoryImpl): FileOpenPreferenceRepository

    @Binds
    @Singleton
    abstract fun bindPdfViewerSettingsRepository(impl: PdfViewerSettingsRepositoryImpl): PdfViewerSettingsRepository

    @Binds
    @Singleton
    abstract fun bindDeepLinkRepository(impl: DeepLinkRepositoryImpl): DeepLinkRepository

    @Binds
    @Singleton
    abstract fun bindCareerInViewRepository(
        impl: CareerInViewRepositoryImpl,
    ): CareerInViewRepository

    @Binds
    @Singleton
    abstract fun bindDocumentRepository(impl: DocumentRepositoryImpl): DocumentRepository

    @Binds
    @Singleton
    abstract fun bindUpdateRepository(impl: UpdateRepositoryImpl): UpdateRepository
}
