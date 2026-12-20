from datetime import datetime
from uuid import uuid4

from django.contrib.auth import BACKEND_SESSION_KEY, login
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.contrib.auth.mixins import LoginRequiredMixin, UserPassesTestMixin
from django.contrib.auth.models import User
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Count, Prefetch
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.templatetags.static import static
from django.urls import reverse
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from django.views import generic
from django.views.decorators.http import require_POST
from django import forms

from quizzes.models import UserResult
from textbook.services import profile_textbook_stats

from . import easter_eggs, winter
from .models import Notification, Profile, StudentGroup


@login_required
@require_POST
def enter_test_student_view(request):
    if not request.user.is_superuser:
        raise PermissionDenied
    with transaction.atomic():
        administrator = User.objects.select_for_update().filter(
            pk=request.user.pk, is_active=True, is_superuser=True,
        ).first()
        if administrator is None or not constant_time_compare(
                request.user.get_session_auth_hash(), administrator.get_session_auth_hash()):
            raise PermissionDenied
        profile = (Profile.objects.filter(test_student_for=administrator)
                   .select_related('user').first())
        if profile is None:
            student = User.objects.create_user(
                username=f'test-student-{uuid4().hex}', first_name='Ученик', last_name='Тестовый',
            )
            Profile.objects.create(user=student, test_student_for=administrator)
        else:
            student = profile.user
            if not student.is_active or student.is_superuser or student.is_staff:
                raise PermissionDenied

    expires = request.session.get_expiry_date()
    browser_close = request.session.get_expire_at_browser_close()
    # Django удаляет исходный сеанс при смене пользователя. Сохраняем только право вернуться.
    login(request, student, backend=request.session[BACKEND_SESSION_KEY])
    request.session.set_expiry(0 if browser_close else expires)
    request.session['test_student_return'] = {
        'admin': administrator.pk, 'hash': administrator.get_session_auth_hash(),
        'expires': expires.isoformat(), 'browser_close': browser_close,
    }
    return redirect('accounts:profile')


@login_required
@require_POST
def leave_test_student_view(request):
    origin = request.session.pop('test_student_return', None)
    if origin is None:
        raise PermissionDenied
    expires = datetime.fromisoformat(origin['expires'])
    administrator = User.objects.filter(
        pk=origin['admin'], is_active=True, is_superuser=True,
        test_student_profile__user=request.user,
    ).first()
    if (administrator is None or expires <= timezone.now()
            or not constant_time_compare(origin['hash'], administrator.get_session_auth_hash())):
        raise PermissionDenied
    login(request, administrator, backend=request.session[BACKEND_SESSION_KEY])
    request.session.set_expiry(0 if origin['browser_close'] else expires)
    return redirect('accounts:profile')


class AlumniForm(forms.ModelForm):
    """
    Карточку выпускника заполняет сам ученик – учитель её не редактирует.
    Поля рисуются в шаблоне вручную: Tailwind сканирует только templates/ и
    static/js/, классы из Python в собранный CSS не попадут.
    """
    class Meta:
        model = Profile
        fields = ['alumni_place', 'alumni_about']


class NameForm(forms.Form):
    """
    Фамилия и имя, которые ученик вписывает сам – один раз.

    «Один раз» держится на самих данных: в форме остаются только пустые поля,
    заполненное ученик не перепишет даже запросом в обход страницы. Отдельного
    флага «уже заполнял» нет – он разошёлся бы с именем, которое учитель
    поправил в админке. Исправляет учитель там же, где и раньше.
    """
    last_name = forms.CharField(max_length=150)
    first_name = forms.CharField(max_length=150)

    def __init__(self, *args, user, **kwargs):
        super().__init__(*args, **kwargs)
        self.user = user
        for name in list(self.fields):
            if getattr(user, name):
                del self.fields[name]

    def clean(self):
        # «иванов» → «Иванов»; остальное не трогаем – «Салтыков-Щедрин» цел.
        return {name: value[:1].upper() + value[1:]
                for name, value in self.cleaned_data.items()}

    def save(self):
        for name, value in self.cleaned_data.items():
            setattr(self.user, name, value)
        self.user.save(update_fields=list(self.cleaned_data))


class AvatarForm(forms.ModelForm):
    """
    Загрузка аватара. Именно ModelForm, а не присваивание `request.FILES`
    напрямую: только форма прогоняет файл через Pillow и отсекает «картинку»,
    которая на деле картинкой не является.
    """
    class Meta:
        model = Profile
        fields = ['avatar']

    def clean_avatar(self):
        avatar = self.cleaned_data['avatar']
        if avatar and avatar.size > 2 * 1024 * 1024:
            raise forms.ValidationError('Файл больше 2 МБ – уменьшите картинку.')
        return avatar


class ProfileView(LoginRequiredMixin, generic.TemplateView):
    template_name = 'registration/profile.html'

    def get_profile_user(self):
        """
        Чей профиль показываем. Чужой доступен только суперпользователю —
        тот же критерий «учителя», что и у отчётов по блокам учебника.
        """
        user_id = self.kwargs.get('user_id')
        if user_id is None or user_id == self.request.user.id:
            return self.request.user
        if not self.request.user.is_superuser:
            raise PermissionDenied
        return get_object_or_404(User, id=user_id)

    def post(self, request, *args, **kwargs):
        """Аватар и карточка выпускника. Только в своём профиле: учитель чужой не трогает."""
        if self.get_profile_user() != request.user:
            raise PermissionDenied
        profile, _ = Profile.objects.get_or_create(user=request.user)

        # Форм на странице четыре, различаем по полю: у аватара – файл, у остальных – свои поля.
        if 'last_name' in request.POST or 'first_name' in request.POST:
            name_form = NameForm(request.POST, user=request.user)
            if not name_form.fields:
                return redirect('accounts:profile')  # всё уже заполнено
            if name_form.is_valid():
                name_form.save()
                return redirect('accounts:profile')
            return self.render_to_response(self.get_context_data(name_form=name_form))

        if 'solution_name_visibility' in request.POST:
            value = request.POST['solution_name_visibility']
            if value in dict(Profile.NAME_VISIBILITY_CHOICES):
                profile.solution_name_visibility = value
                profile.save(update_fields=['solution_name_visibility'])
            return redirect('accounts:profile')

        if winter.participant(request) and 'streak' in (
                request.POST.get('easter_egg'), request.POST.get('easter_egg_debug')):
            raise PermissionDenied
        if 'easter_egg_debug' in request.POST:
            if not request.user.is_superuser:
                raise PermissionDenied
            easter_eggs.debug_toggle(request.user, request.POST['easter_egg_debug'])
            return redirect(f"{reverse('accounts:profile')}#easter-eggs")

        if 'easter_egg' in request.POST:
            easter_eggs.switch(profile, request.POST['easter_egg'], request.POST.get('on') == '1')
            # Карточка переключается fetch'ем и перерисовывается сама – страница
            # не перезагружается и не уезжает наверх. Без JS – обычный возврат.
            if request.headers.get('X-Requested-With') == 'fetch':
                return HttpResponse(status=204)
            return redirect(f"{reverse('accounts:profile')}#easter-eggs")

        if 'alumni_about' in request.POST:
            alumni_form = AlumniForm(request.POST, instance=profile)
            if alumni_form.is_valid():
                alumni_form.save()
            return redirect('accounts:profile')

        old_avatar = profile.avatar.name
        form = AvatarForm(request.POST, request.FILES, instance=profile)
        if form.is_valid():
            form.save()
            # Django файлы при замене не удаляет (откат транзакции оставил бы битую
            # ссылку), поэтому чистим сами — уже после успешного save().
            if old_avatar and old_avatar != profile.avatar.name:
                profile.avatar.storage.delete(old_avatar)
            return redirect('accounts:profile')
        return self.render_to_response(self.get_context_data(
            avatar_error=form.errors.get('avatar', ['Не удалось загрузить файл'])[0]
        ))

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        user = self.get_profile_user()
        is_own = user == self.request.user

        profile = getattr(user, 'profile', None)
        recent_results = list(
            UserResult.objects.filter(user=user).select_related('quiz')
            .annotate(max_score=Count('quiz__questions', distinct=True))
            .order_by('-date_completed')[:5]
        )
        for result in recent_results:
            if result.quiz.classwork_final and hasattr(result, 'classwork_attempt'):
                result.max_score = result.classwork_attempt.final_max_score
        context.update({
            'profile_user': user,
            'profile': profile,
            'group': profile.group if profile else None,
            'is_own': is_own,
            'is_ege': profile.is_ege if profile else False,
            'textbook': profile_textbook_stats(user),
            'recent_results': recent_results,
            # Правки к статьям и ответ учителя на них (textbook.Suggestion). В
            # профиле – последние 8, чтобы активный автор не растягивал страницу;
            # все – на textbook:suggestions.
            'suggestions': list(user.suggestions.select_related('article')[:8]),
            'suggestions_total': user.suggestions.count(),
            'name_visibility_options': Profile.NAME_VISIBILITY_OPTIONS,
            'easter_egg_cards': easter_eggs.cards(user) if is_own else [],
            # Отладка текстов и картинок: суперпользователь в своём профиле
            # видит у каждой пасхалки закрытую карточку, открытую и уведомление.
            'easter_egg_preview': easter_eggs.EGGS if is_own and user.is_superuser else [],
        })
        if is_own and 'name_form' not in context:
            name_form = NameForm(user=user)
            context['name_form'] = name_form if name_form.fields else None

        # Учителю — переключение между учениками прямо из профиля.
        if self.request.user.is_superuser:
            context['students'] = (
                # is_active=False – ученика выключил учитель, в работу его не берём
                User.objects.filter(is_superuser=False, is_active=True)
                .select_related('profile__group')
                .order_by('profile__group__name', 'last_name', 'username')
            )
            if is_own:
                context['test_student'] = (Profile.objects.filter(test_student_for=user)
                                           .select_related('user', 'group').first())

        if is_own and winter.participant(self.request):
            context['easter_egg_cards'] = [c for c in context['easter_egg_cards'] if c['egg'].key != 'streak']
            context['easter_egg_preview'] = [e for e in context['easter_egg_preview'] if e.key != 'streak']
        return context


class AlumniView(UserPassesTestMixin, generic.ListView):
    """
    Архив выпускных классов: общее фото, слово учителя и карточки.

    Страница внутренняя: ссылки в шапке сайта нет, вход только из профиля, и
    посторонний получает 403 – то же правило, что и на чужом профиле ученика.
    """
    raise_exception = True
    template_name = 'accounts/alumni.html'
    context_object_name = 'groups'

    def test_func(self):
        return self.request.user.is_superuser

    def get_queryset(self):
        groups = list(
            StudentGroup.objects
            .exclude(graduation_year=None)
            .prefetch_related(Prefetch('students', queryset=(
                Profile.objects.select_related('user')
                .order_by('user__first_name', 'user__last_name')
            )))
            .order_by('-graduation_year', 'name')
        )
        # Самый ранний выпуск – первый. Год не зашит в код: появится класс
        # старше, и «первым» станет он, без правок шаблона.
        if groups:
            first_year = groups[-1].graduation_year
            for group in groups:
                group.is_first = group.graduation_year == first_year
        return groups


class LoginForm(AuthenticationForm):
    """Вход, который отличает выключенный учителем аккаунт от неверного пароля.

    Стандартный ModelBackend отбрасывает неактивного пользователя до проверки
    пароля, и ученик видел бы «неверный пароль». Бэкенд не меняем
    (AllowAllUsersModelBackend оставил бы живыми сессии выключенных), а здесь
    сами проверяем пароль неактивного – и только тогда говорим, в чём дело."""

    error_messages = {
        **AuthenticationForm.error_messages,
        'invalid_login': 'Неверный логин или пароль. Попробуйте снова.',
        'inactive': 'Учётная запись отключена – обратитесь к учителю.',
    }

    def clean(self):
        try:
            return super().clean()
        except ValidationError:
            user = User.objects.filter(username=self.cleaned_data.get('username'),
                                       is_active=False).first()
            if user and user.check_password(self.cleaned_data.get('password') or ''):
                raise ValidationError(self.error_messages['inactive'], code='inactive')
            raise


class JoinForm(UserCreationForm):
    """Регистрация по коду класса: ученик заводит себя сам и сразу входит."""

    code = forms.CharField(label='Код класса', max_length=20)

    class Meta(UserCreationForm.Meta):
        fields = ('code', 'last_name', 'first_name', 'username')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Учитель узнаёт ученика в отчётах по ФИО – без него там одни логины
        self.fields['last_name'].required = True
        self.fields['first_name'].required = True
        self.fields['username'].label = 'Логин'
        self.group = None

    def clean_code(self):
        self.group = StudentGroup.by_join_code(self.cleaned_data['code'])
        if self.group is None:
            raise ValidationError('Код не подошёл. Проверьте его или спросите у учителя: '
                                  'у кода есть срок действия.')
        return self.cleaned_data['code']

    @transaction.atomic
    def save(self):
        user = super().save(commit=False)
        user.is_active = True
        user.save()
        Profile.objects.create(user=user, group=self.group,
                               is_ege=self.group.is_ege_class)
        return user


def join_view(request):
    """/accounts/join/ – регистрация по коду класса: ученик сразу входит на сайт.

    `?code=` подставляет код в форму: по такой ссылке ведёт QR с объявления,
    чтобы ученик не переписывал «ЕГЭ» с бумаги. Код и так напечатан на
    объявлении, так что в адресе он ничего нового не выдаёт."""
    if request.user.is_authenticated:
        return redirect('home')
    form = JoinForm(request.POST or None,
                    initial={'code': request.GET.get('code', '')})
    if request.method == 'POST' and form.is_valid():
        user = form.save()
        return render(request, 'accounts/join.html', {'done': True, 'group': form.group,
                                                      'username': user.username})
    return render(request, 'accounts/join.html', {'form': form})


@login_required
@require_POST
def easter_egg_found_view(request, key):
    """Секрет на странице выполнен: пасхалка открыта и включена."""
    if key == 'streak' and winter.participant(request):
        raise PermissionDenied
    if key not in easter_eggs.EGGS_BY_KEY:
        return JsonResponse({'error': 'Нет такой пасхалки'}, status=404)
    egg = easter_eggs.EGGS_BY_KEY[key]
    return JsonResponse({'new': easter_eggs.unlock(request.user, key),
                         'title': egg.title, 'image': static(egg.image), 'toast': egg.toast})


@login_required
@require_POST
def za_warudo_use_view(request):
    """Остановить время на идущей работе с таймером. Статус – из логики."""
    kind = request.POST.get('kind', '')
    raw = request.POST.get('id', '')
    obj_id = int(raw) if raw.isdigit() else None
    # Вариант живёт таймером в браузере: «начат» – это запись в сессии, её
    # кладёт ege_detail_view. У остальных работ начало видно по объекту.
    started = bool(obj_id and request.session.get(f'ege_{obj_id}_start'))
    status, payload = easter_eggs.use_za_warudo(request.user, kind, obj_id, started=started)
    return JsonResponse(payload, status=status)


@login_required
def notifications_view(request):
    """
    Уведомления ученика. Открыл страницу – значит прочитал: непрочитанные
    подсвечены в этот раз и гаснут к следующему, колокольчик обнуляется.
    """
    items = list(request.user.notifications.all()[:100])
    unread = [n.pk for n in items if n.read_at is None]
    if unread:
        Notification.objects.filter(pk__in=unread).update(read_at=timezone.now())
    # Новые – на виду, прочитанные – под «Прочитанные (N)»: колокольчик ведёт
    # за новым, и старое не должно отодвигать его вниз страницы.
    sections = [
        (label,
         [n for n in items if n.kind == kind and n.read_at is None],
         [n for n in items if n.kind == kind and n.read_at is not None])
        for kind, label in Notification.KIND_CHOICES
    ]
    return render(request, 'accounts/notifications.html', {'sections': sections})
