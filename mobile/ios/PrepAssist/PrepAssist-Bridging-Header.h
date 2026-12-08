//
//  Use this file to import your target's public headers that you would like to expose to Swift.
//

#import "ShareIntentModule.h"
#if __has_include(<Singular_React_Native/SingularBridge.h>)
#import <Singular_React_Native/SingularBridge.h>
#elif __has_include(<SingularBridge.h>)
#import <SingularBridge.h>
#elif __has_include("SingularBridge.h")
#import "SingularBridge.h"
#endif
