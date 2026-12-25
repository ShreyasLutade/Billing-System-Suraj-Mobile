import cv2, numpy as np
b=cv2.imread('straight.png')
r=b.copy()
# phone: its clean lower half, mirrored, is the upper half
top=257; hgt=443-top
r[top-hgt:top,786:1072]=b[top:top+hgt,786:1072][::-1]
# the faint logo on its back
c=cv2.GaussianBlur(r[224:292,834:846].mean(1,keepdims=True).astype(np.float32),(1,9),0).reshape(68,1,3); r[224:292,846:897]=c
cv2.imwrite('p.png',r[60:450,780:1080])
