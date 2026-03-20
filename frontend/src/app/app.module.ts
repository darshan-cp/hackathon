import { APP_INITIALIZER, NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { HTTP_INTERCEPTORS, HttpClientModule } from '@angular/common/http';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { authAppInitializer } from './auth-initializer';
import { themeInitializer } from './theme-initializer';
import { AuthService } from './services/auth.service';
import { ThemeService } from './services/theme.service';
import { AuthInterceptor } from './interceptors/auth.interceptor';
import { AppShellComponent } from './layout/app-shell/app-shell.component';
import { DashboardComponent } from './pages/dashboard/dashboard.component';
import { UploadComponent } from './pages/upload/upload.component';
import { CallDetailComponent } from './pages/call-detail/call-detail.component';
import { MetricCardComponent } from './components/metric-card/metric-card.component';
import { KeywordListComponent } from './components/keyword-list/keyword-list.component';
import { SentimentChartComponent } from './components/sentiment-chart/sentiment-chart.component';
import { ScoreTrendChartComponent } from './components/score-trend-chart/score-trend-chart.component';
import { DetailSectionCardComponent } from './components/detail-section-card/detail-section-card.component';
import { LoginComponent } from './pages/login/login.component';
import { SignupComponent } from './pages/signup/signup.component';
import { AuthMarketingComponent } from './components/auth-marketing/auth-marketing.component';
import { CallsAnalysisComponent } from './pages/calls-analysis/calls-analysis.component';
import { SettingsComponent } from './pages/settings/settings.component';
import { TranscriptViewerComponent } from './components/transcript-viewer/transcript-viewer.component';
import { RecordingWaveformComponent } from './components/recording-waveform/recording-waveform.component';
import { ToastContainerComponent } from './components/toast-container/toast-container.component';

@NgModule({
  declarations: [
    AppComponent,
    ToastContainerComponent,
    AppShellComponent,
    LoginComponent,
    SignupComponent,
    AuthMarketingComponent,
    CallsAnalysisComponent,
    SettingsComponent,
    DashboardComponent,
    UploadComponent,
    CallDetailComponent,
    MetricCardComponent,
    KeywordListComponent,
    SentimentChartComponent,
    ScoreTrendChartComponent,
    DetailSectionCardComponent,
    TranscriptViewerComponent,
    RecordingWaveformComponent,
  ],
  imports: [
    BrowserModule,
    HttpClientModule,
    ReactiveFormsModule,
    FormsModule,
    AppRoutingModule,
  ],
  providers: [
    {
      provide: APP_INITIALIZER,
      useFactory: themeInitializer,
      deps: [ThemeService],
      multi: true,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: authAppInitializer,
      deps: [AuthService],
      multi: true,
    },
    {
      provide: HTTP_INTERCEPTORS,
      useClass: AuthInterceptor,
      multi: true,
    },
  ],
  bootstrap: [AppComponent],
})
export class AppModule {}
