from django.urls import path
from . import winter, winter_stats
from .views import (
    ProfileView, easter_egg_found_view, enter_test_student_view, join_view,
    leave_test_student_view, notifications_view,
    za_warudo_use_view,
)

app_name = 'accounts'

urlpatterns = [
    path('winter/', winter.save, name='winter'),
    path('winter/room/', winter.room, name='room'),
    path('winter/room/players/', winter_stats.players, name='room_players'),
    path('winter/room/statistics/', winter_stats.board, name='room_statistics'),
    path('winter/room/square/', winter.room_square, name='room_square'),
    path('winter/room/tasks/', winter.room_tasks, name='room_tasks'),
    path('winter/room/tasks/<str:task_id>/run/', winter.room_run, name='room_run'),
    path('winter/room/tasks/<str:task_id>/file/', winter.room_task_file, name='room_task_file'),
    path('winter/room/tv-packs/<slug:film>/media/<str:clip>', winter.room_clip),
    path('winter/room/ads/<str:asset>', winter.room_ad, name='room_ad'),
    path('winter/room/memes/<str:asset>', winter.room_meme, name='room_meme'),
    path('winter/room/<str:asset>', winter.room),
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
