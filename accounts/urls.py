from django.urls import path
from .views import (
    ProfileView, easter_egg_found_view, enter_test_student_view, join_view,
    leave_test_student_view, notifications_view,
    za_warudo_use_view,
)

app_name = 'accounts'

urlpatterns = [
    path('profile/', ProfileView.as_view(), name='profile'),
    # Профиль ученика — только для суперпользователя (проверка в ProfileView).
    path('profile/<int:user_id>/', ProfileView.as_view(), name='student_profile'),
    path('test-student/enter/', enter_test_student_view, name='enter_test_student'),
    path('test-student/leave/', leave_test_student_view, name='leave_test_student'),
    path('notifications/', notifications_view, name='notifications'),
    path('join/', join_view, name='join'),
    path('easter-eggs/<slug:key>/found/', easter_egg_found_view, name='easter_egg_found'),
    path('za-warudo/use/', za_warudo_use_view, name='za_warudo_use'),
]
